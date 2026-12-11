"use client";

import { useCallback, useEffect, useState } from "react";
import MobileHeader from "@/components/MobileHeader";
import SideNav from "@/components/SideNav";
import AuthGuard from "@/components/AuthGuard";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  Modal,
  PageBody,
  PageHeader,
  StateRow,
  TableWrap,
  fieldClass,
  fieldInlineClass,
  tableClass,
  tdClass,
  thClass,
  theadClass,
  trClass,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { canEditAttendance } from "@/lib/access";
import { formatDMY, weekdayOf } from "@/lib/format";
import { todayIso } from "@/lib/week";
import type { Holiday, LeaveRequest, LeaveType } from "@/lib/types";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function dates(l: Pick<LeaveRequest, "fromDate" | "toDate">): string {
  return l.fromDate === l.toDate ? formatDMY(l.fromDate) : `${formatDMY(l.fromDate)} – ${formatDMY(l.toDate)}`;
}

function StatusBadge({ status }: { status: LeaveRequest["status"] }) {
  const tone = {
    Pending: "border-on-surface bg-yellow-400 text-black",
    Approved: "border-green-700 bg-green-600 text-white",
    Rejected: "border-error text-error",
  }[status];
  return <span className={`inline-block border px-2 py-0.5 font-label-sm text-[11px] uppercase ${tone}`}>{status}</span>;
}

function ApplyModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [fromDate, setFromDate] = useState(todayIso());
  const [toDate, setToDate] = useState(todayIso());
  const [type, setType] = useState<LeaveType>("Full Day");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post("/leave/requests", {
        fromDate,
        toDate: type === "Half Day" ? fromDate : toDate,
        type,
        reason,
      });
      onDone();
    } catch (err) {
      setError(errorText(err, "Couldn't send the request."));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Apply for leave"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy || !reason.trim()}>
            {busy ? "Sending…" : "Send request"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <ErrorNote>{error}</ErrorNote>}
        <Field label="Type">
          <select className={fieldClass} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            <option>Full Day</option>
            <option>Half Day</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={type === "Half Day" ? "Date" : "From"}>
            <input type="date" className={fieldClass} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </Field>
          {type === "Full Day" && (
            <Field label="To">
              <input type="date" className={fieldClass} value={toDate} min={fromDate} onChange={(e) => setToDate(e.target.value)} />
            </Field>
          )}
        </div>
        <Field label="Reason">
          <textarea className={fieldClass} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <p className="font-data-mono text-[12px] text-on-surface-variant">
          Sundays and holidays inside the dates don&apos;t count as leave.
        </p>
      </div>
    </Modal>
  );
}

function DecideModal({
  leave,
  onClose,
  onDone,
}: {
  leave: LeaveRequest;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(status: "Approved" | "Rejected") {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ markedDays: number }>(`/leave/requests/${leave.id}/decision`, { status, note });
      onDone(
        status === "Approved"
          ? `Approved — ${result.markedDays} day(s) marked in attendance for ${leave.employeeName}.`
          : `Rejected ${leave.employeeName}'s request.`
      );
    } catch (err) {
      setError(errorText(err, "Couldn't save the decision."));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Leave — ${leave.employeeName}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={() => decide("Rejected")} disabled={busy}>
            Reject
          </Button>
          <Button variant="primary" onClick={() => decide("Approved")} disabled={busy}>
            Approve
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {error && <ErrorNote>{error}</ErrorNote>}
        <p>
          <span className="text-on-surface-variant">Dates:</span> {dates(leave)} ({leave.type})
        </p>
        <p>
          <span className="text-on-surface-variant">Reason:</span> {leave.reason}
        </p>
        <Field label="Note (optional)">
          <textarea className={fieldClass} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="font-data-mono text-[12px] text-on-surface-variant">
          Approving marks each working day as {leave.type === "Half Day" ? "Half Day" : "Leave"} in attendance. A day
          they already checked in is left as it is.
        </p>
      </div>
    </Modal>
  );
}

function LeaveInner() {
  const { user } = useAuth();
  const isApprover = canEditAttendance(user);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [deciding, setDeciding] = useState<LeaveRequest | null>(null);
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayName, setHolidayName] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, h] = await Promise.all([
        api.get<LeaveRequest[]>("/leave/requests"),
        api.get<Holiday[]>("/leave/holidays"),
      ]);
      setRequests(r);
      setHolidays(h);
      setError(null);
    } catch (err) {
      setError(errorText(err, "Failed to load leave and holidays."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(load);
  }, [load]);

  async function run(key: string, action: () => Promise<unknown>, failMessage: string) {
    setBusyKey(key);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorText(err, failMessage));
    } finally {
      setBusyKey(null);
    }
  }

  const pending = requests.filter((r) => r.status === "Pending");
  const thisYear = `${todayIso().slice(0, 4)}-01-01`;
  const shownHolidays = holidays.filter((h) => h.date >= thisYear);
  const today = todayIso();

  return (
    <>
      <MobileHeader />
      <SideNav active="leave" />
      <PageBody>
        <PageHeader
          title="Leave & Holidays"
          actions={
            <Button variant="primary" onClick={() => setApplying(true)}>
              + Apply for leave
            </Button>
          }
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        {notice && (
          <p role="status" className="border border-on-surface px-3 py-2 font-label-sm text-sm">
            {notice}
          </p>
        )}

        {isApprover && (
          <Card title={`Waiting for approval (${pending.length})`} bodyClassName="">
            <TableWrap className="border-0">
              <table className={tableClass}>
                <thead className={theadClass}>
                  <tr>
                    <th className={thClass}>Employee</th>
                    <th className={thClass}>Dates</th>
                    <th className={thClass}>Type</th>
                    <th className={thClass}>Reason</th>
                    <th className={thClass}></th>
                  </tr>
                </thead>
                <tbody>
                  {loading && <StateRow colSpan={5}>Loading…</StateRow>}
                  {!loading && pending.length === 0 && <StateRow colSpan={5}>Nothing waiting.</StateRow>}
                  {pending.map((l) => (
                    <tr key={l.id} className={trClass}>
                      <td data-title className={`${tdClass} font-medium`}>{l.employeeName || "—"}</td>
                      <td data-label="Dates" className={tdClass}>{dates(l)}</td>
                      <td data-label="Type" className={tdClass}>{l.type}</td>
                      <td data-label="Reason" className={tdClass}>{l.reason}</td>
                      <td data-actions className={`${tdClass} text-right`}>
                        <Button size="sm" variant="primary" onClick={() => setDeciding(l)}>
                          Decide
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>
        )}

        <Card title={isApprover ? "All requests" : "My requests"} bodyClassName="">
          <TableWrap className="border-0">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  {isApprover && <th className={thClass}>Employee</th>}
                  <th className={thClass}>Dates</th>
                  <th className={thClass}>Type</th>
                  <th className={thClass}>Reason</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Decision</th>
                  <th className={thClass}></th>
                </tr>
              </thead>
              <tbody>
                {loading && <StateRow colSpan={7}>Loading…</StateRow>}
                {!loading && requests.length === 0 && <StateRow colSpan={7}>No leave requests yet.</StateRow>}
                {requests.map((l) => (
                  <tr key={l.id} className={trClass}>
                    {isApprover && <td data-title className={`${tdClass} font-medium`}>{l.employeeName || "—"}</td>}
                    <td data-title={isApprover ? undefined : true} data-label={isApprover ? "Dates" : undefined} className={tdClass}>
                      {dates(l)}
                    </td>
                    <td data-label="Type" className={tdClass}>{l.type}</td>
                    <td data-label="Reason" className={tdClass}>{l.reason}</td>
                    <td data-aside className={tdClass}>
                      <StatusBadge status={l.status} />
                    </td>
                    <td data-label="Decision" className={`${tdClass} text-on-surface-variant`}>
                      {l.status === "Pending"
                        ? "—"
                        : `${l.decidedByName || "—"}${l.decisionNote ? `: ${l.decisionNote}` : ""}`}
                    </td>
                    <td data-actions className={`${tdClass} text-right`}>
                      {l.status === "Pending" && l.employeeId === user?.id && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyKey === l.id}
                          onClick={() =>
                            run(l.id, () => api.delete(`/leave/requests/${l.id}`), "Couldn't withdraw the request.")
                          }
                        >
                          Withdraw
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>

        <Card title="Holidays" bodyClassName="">
          {isApprover && (
            <form
              className="flex flex-wrap items-end gap-2 border-b border-on-surface p-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  "holiday:add",
                  async () => {
                    await api.post("/leave/holidays", { date: holidayDate, name: holidayName });
                    setHolidayDate("");
                    setHolidayName("");
                  },
                  "Couldn't add the holiday."
                );
              }}
            >
              <input
                type="date"
                aria-label="Holiday date"
                required
                className={fieldInlineClass}
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
              />
              <input
                type="text"
                aria-label="Holiday name"
                placeholder="Name, e.g. Diwali"
                required
                className={`${fieldInlineClass} min-w-0 flex-1`}
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
              />
              <Button type="submit" variant="primary" disabled={busyKey === "holiday:add"}>
                Add holiday
              </Button>
            </form>
          )}
          <TableWrap className="border-0">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  <th className={thClass}>Date</th>
                  <th className={thClass}>Day</th>
                  <th className={thClass}>Holiday</th>
                  {isApprover && <th className={thClass}></th>}
                </tr>
              </thead>
              <tbody>
                {loading && <StateRow colSpan={4}>Loading…</StateRow>}
                {!loading && shownHolidays.length === 0 && (
                  <StateRow colSpan={4}>
                    {isApprover ? "No holidays yet. Add the dates the office is closed." : "No holidays announced yet."}
                  </StateRow>
                )}
                {shownHolidays.map((h) => (
                  <tr key={h.date} className={`${trClass} ${h.date < today ? "opacity-50" : ""}`}>
                    <td data-aside className={`${tdClass} font-data-mono`}>{formatDMY(h.date)}</td>
                    <td data-label="Day" className={tdClass}>{weekdayOf(h.date)}</td>
                    <td data-title className={`${tdClass} font-medium`}>{h.name}</td>
                    {isApprover && (
                      <td data-actions className={`${tdClass} text-right`}>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyKey === h.date}
                          onClick={() =>
                            run(h.date, () => api.delete(`/leave/holidays/${h.date}`), "Couldn't remove the holiday.")
                          }
                        >
                          Remove
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      </PageBody>

      {applying && (
        <ApplyModal
          onClose={() => setApplying(false)}
          onDone={() => {
            setApplying(false);
            setNotice("Leave request sent.");
            load();
          }}
        />
      )}
      {deciding && (
        <DecideModal
          leave={deciding}
          onClose={() => setDeciding(null)}
          onDone={(message) => {
            setDeciding(null);
            setNotice(message);
            load();
          }}
        />
      )}
    </>
  );
}

export default function LeavePage() {
  return (
    <AuthGuard>
      <LeaveInner />
    </AuthGuard>
  );
}
