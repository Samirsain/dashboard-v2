import { sheetsConfig } from "../config/sheets.config";
import { dataService, type SheetRecord } from "./data.service";
import { usersService } from "./users.service";
import { attendanceService } from "./attendance.service";
import { holidaysService } from "./holidays.service";
import { pushService } from "./push.service";
import { canEditAttendance } from "../utils/access";
import { addDaysIso } from "../utils/date";
import { generateId } from "../utils/id";
import { AppError } from "../utils/AppError";
import type { JwtClaims, LeaveRequest, LeaveStatus, LeaveType, User } from "../types";

const entity = sheetsConfig.leaveRequests;
const MAX_DAYS = 31;

/**
 * Approving leave writes attendance for past and future dates, which is what
 * "Edit Attendance" already allows — so the same people approve: MD always,
 * a PC only if granted Edit Attendance.
 */
export const canApproveLeave = canEditAttendance;

function toLeave(r: SheetRecord, names: Map<string, string>): LeaveRequest {
  return {
    id: r["Leave ID"] ?? "",
    employeeId: r["Employee ID"] ?? "",
    employeeName: names.get(r["Employee ID"] ?? "") ?? "",
    fromDate: r["From"] ?? "",
    toDate: r["To"] ?? "",
    type: (r["Type"] as LeaveType) || "Full Day",
    reason: r["Reason"] ?? "",
    status: (r["Status"] as LeaveStatus) || "Pending",
    decidedBy: r["Decided By"] ?? "",
    decidedByName: names.get(r["Decided By"] ?? "") ?? "",
    decidedAt: r["Decided At"] ?? "",
    decisionNote: r["Decision Note"] ?? "",
    createdAt: r["CreatedAt"] ?? "",
  };
}

async function nameMap(): Promise<Map<string, string>> {
  return new Map((await usersService.list()).map((u) => [u.id, u.name]));
}

/** "2026-12-24" or "2026-12-24 to 2026-12-26". */
function span(from: string, to: string): string {
  return from === to ? from : `${from} to ${to}`;
}

function isSundayIso(iso: string): boolean {
  return new Date(`${iso}T12:00:00Z`).getUTCDay() === 0;
}

/** The days in [from, to] that are actually working days — Sundays and holidays don't use up leave. */
export async function workingDaysBetween(from: string, to: string): Promise<string[]> {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) {
    if (!isSundayIso(d) && !(await holidaysService.isHoliday(d))) days.push(d);
  }
  return days;
}

function approversOf(users: User[]): string[] {
  return users
    .filter((u) => u.status === "Active" && canApproveLeave({ ...u, sub: u.id } as JwtClaims))
    .map((u) => u.id);
}

export const leaveService = {
  /** Approvers see every request; everyone else sees their own. Newest first. */
  async list(user: JwtClaims): Promise<LeaveRequest[]> {
    const [records, names] = await Promise.all([
      canApproveLeave(user) ? dataService.findAll(entity) : dataService.findWhere(entity, "Employee ID", user.sub),
      nameMap(),
    ]);
    return records.map((r) => toLeave(r, names)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async pendingCount(): Promise<number> {
    return (await dataService.findWhere(entity, "Status", "Pending")).length;
  },

  async create(
    user: JwtClaims,
    input: { fromDate: string; toDate: string; type: LeaveType; reason: string }
  ): Promise<LeaveRequest> {
    if (input.toDate < input.fromDate) throw AppError.badRequest("'To' date can't be before 'From' date.");
    if (input.type === "Half Day" && input.toDate !== input.fromDate) {
      throw AppError.badRequest("A half day is a single date — set From and To to the same day.");
    }
    if (addDaysIso(input.fromDate, MAX_DAYS - 1) < input.toDate) {
      throw AppError.badRequest(`One request can cover at most ${MAX_DAYS} days.`);
    }
    if ((await workingDaysBetween(input.fromDate, input.toDate)).length === 0) {
      throw AppError.badRequest("Those dates are all Sundays or holidays — no leave needed.");
    }

    const record: SheetRecord = {
      "Leave ID": generateId("LV"),
      "Employee ID": user.sub,
      From: input.fromDate,
      To: input.toDate,
      Type: input.type,
      Reason: input.reason,
      Status: "Pending",
      "Decided By": "",
      "Decided At": "",
      "Decision Note": "",
      CreatedAt: new Date().toISOString(),
    };
    const saved = await dataService.append(entity, record);

    const users = await usersService.list();
    const names = new Map(users.map((u) => [u.id, u.name]));
    pushService.notify(
      approversOf(users).filter((id) => id !== user.sub),
      {
        title: "Leave request",
        body: `${names.get(user.sub) ?? "Someone"}: ${span(input.fromDate, input.toDate)} (${input.type})`,
        url: "/leave",
      }
    );
    return toLeave(saved, names);
  },

  /**
   * Approve or reject a pending request. Approving marks each working day in
   * the range as Leave (or Half Day) in attendance — except a day the person
   * already checked in on, which is left alone rather than wiping a real
   * check-in.
   */
  async decide(
    id: string,
    approver: JwtClaims,
    status: Exclude<LeaveStatus, "Pending">,
    note: string
  ): Promise<{ leave: LeaveRequest; markedDays: number }> {
    const record = await dataService.findById(entity, id);
    if (!record) throw AppError.notFound("Leave request not found.");
    if (record["Status"] !== "Pending") throw AppError.conflict("This request has already been decided.");
    const employeeId = record["Employee ID"] ?? "";
    if (employeeId === approver.sub && approver.role !== "MD") {
      throw AppError.forbidden("You can't approve your own leave.");
    }

    const saved = await dataService.updateById(entity, id, {
      Status: status,
      "Decided By": approver.sub,
      "Decided At": new Date().toISOString(),
      "Decision Note": note,
    });

    let markedDays = 0;
    if (status === "Approved") {
      const attendanceStatus = record["Type"] === "Half Day" ? "Half Day" : "Leave";
      const checkedIn = new Set(
        (await attendanceService.history(employeeId)).filter((a) => a.checkIn).map((a) => a.date)
      );
      for (const day of await workingDaysBetween(record["From"] ?? "", record["To"] ?? "")) {
        if (attendanceStatus === "Leave" && checkedIn.has(day)) continue;
        await attendanceService.markStatus([employeeId], day, attendanceStatus, approver.sub);
        markedDays++;
      }
    }

    const names = await nameMap();
    pushService.notify([employeeId], {
      title: `Leave ${status.toLowerCase()}`,
      body: `${span(record["From"] ?? "", record["To"] ?? "")}${note ? ` — ${note}` : ""}`,
      url: "/leave",
    });
    return { leave: toLeave(saved, names), markedDays };
  },

  /** Withdraw your own request while it's still pending. */
  async cancel(id: string, user: JwtClaims): Promise<void> {
    const record = await dataService.findById(entity, id);
    if (!record) throw AppError.notFound("Leave request not found.");
    if (record["Employee ID"] !== user.sub) throw AppError.forbidden("You can only withdraw your own request.");
    if (record["Status"] !== "Pending") throw AppError.conflict("Only a pending request can be withdrawn.");
    await dataService.deleteById(entity, id);
  },
};
