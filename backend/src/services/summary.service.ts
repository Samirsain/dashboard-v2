import { usersService } from "./users.service";
import { tasksService } from "./tasks.service";
import { attendanceService } from "./attendance.service";
import { workflowService } from "./workflow.service";
import { ticketService } from "./ticket.service";
import { leaveService } from "./leave.service";
import { holidaysService } from "./holidays.service";
import { pushService, type PushMessage } from "./push.service";
import { todayIso } from "../utils/date";

/** Sunday or holiday: nobody is at work, so there's nothing to summarise. */
async function isOffToday(today: string): Promise<boolean> {
  return new Date(`${today}T12:00:00Z`).getUTCDay() === 0 || (await holidaysService.isHoliday(today));
}

export const summaryService = {
  /** The morning numbers for the MD, as one notification. */
  async build(today = todayIso()): Promise<PushMessage> {
    const [overdue, dueToday, day, workflow, tickets, pendingLeave] = await Promise.all([
      tasksService.getOverdue(today),
      tasksService.getDueToday(today),
      attendanceService.day(today),
      workflowService.getOverview(),
      ticketService.getAllTickets(),
      leaveService.pendingCount(),
    ]);
    const notIn = day.filter((d) => !d.attendance).length;
    const onLeave = day.filter((d) => d.attendance?.status === "Leave").length;
    const openTickets = (tickets ?? []).filter((t) => t.status === "Pending" || t.status === "Reopened").length;
    const dueOpen = dueToday.filter((t) => t.status !== "Completed").length;

    return {
      title: `Good morning — ${today}`,
      body: [
        `Not checked in: ${notIn} · On leave: ${onLeave}`,
        `Overdue tasks: ${overdue.length} · Due today: ${dueOpen}`,
        `Workflow steps overdue: ${workflow.totals.overdueSteps}`,
        `Leave to approve: ${pendingLeave} · Open tickets: ${openTickets}`,
      ].join("\n"),
      url: "/",
    };
  },

  /** Sends the summary to every active MD. Skipped on Sundays and holidays. */
  async sendMorningSummary(): Promise<{ sent: boolean; reason?: string; delivered?: number }> {
    const today = todayIso();
    if (await isOffToday(today)) return { sent: false, reason: "Sunday or holiday" };
    const mds = (await usersService.list()).filter((u) => u.role === "MD" && u.status === "Active");
    const delivered = await pushService.send(
      mds.map((u) => u.id),
      await this.build(today)
    );
    return { sent: true, delivered };
  },
};
