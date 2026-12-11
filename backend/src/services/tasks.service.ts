import { sheetsConfig } from "../config/sheets.config";
import { dataService, type SheetRecord } from "./data.service";
import { activityService } from "./activity.service";
import { revisionsService } from "./revisions.service";
import { usersService } from "./users.service";
import { pushService } from "./push.service";
import { buildOriginalDueDates } from "../utils/dueDates";
import { generateUuid } from "../utils/id";
import { formatTimestamp, isBeforeToday, isToday, isWithinNextDays, todayIso } from "../utils/date";
import { AppError } from "../utils/AppError";
import type { DoerSummary, Task, TaskPriority, TaskStatus, TaskWithDoer, User } from "../types";

const entity = sheetsConfig.tasks;

function toTask(record: SheetRecord): Task {
  return {
    id: record["Task ID"] ?? "",
    listId: record["List ID"] ?? "",
    title: record["Title"] ?? "",
    description: record["Description"] ?? "",
    assignedDoerId: record["Assigned Doer ID"] ?? "",
    doerName: record["Doer Name"] ?? "",
    priority: (record["Priority"] as TaskPriority) || "Normal",
    dueDate: record["Due Date"] ?? "",
    // Overwritten by list()/getById() once revisions are joined; a task that
    // was never revised keeps its own due date as the original.
    originalDueDate: record["Due Date"] ?? "",
    status: (record["Status"] as TaskStatus) || "Pending",
    revisionDate: record["Revision Date"] ?? "",
    revisionCount: Number(record["Revision Count"] || 0),
    department: record["Department"] ?? "",
    createdBy: record["CreatedBy"] ?? "",
    createdAt: record["CreatedAt"] ?? "",
    updatedAt: record["UpdatedAt"] ?? "",
    repeatType: (record["Repeat Type"] as any) || "None",
    repeatValue: record["Repeat Value"] ?? "",
  };
}

function toDoerSummary(user: User): DoerSummary {
  return {
    id: user.id,
    name: user.name,
    mobile: user.mobile,
    email: user.email,
    department: user.department,
    role: user.role,
  };
}

/** Fetches a doer, rejecting with a 400 INVALID_DOER_ID (not 404) if absent. */
async function requireDoer(doerId: string): Promise<User> {
  const user = await usersService.getById(doerId).catch(() => null);
  if (!user) {
    throw AppError.badRequest(
      `Assigned Doer ID "${doerId}" does not exist in DOERLIST`,
      "INVALID_DOER_ID"
    );
  }
  return user;
}

export const tasksService = {
  /** Plain TASKLIST rows, no DOERLIST join — used internally for filtering/aggregation. */
  async listRaw(filters?: {
    assignedDoerId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    department?: string;
  }): Promise<Task[]> {
    const records = await dataService.findAll(entity);
    let tasks = records.map(toTask);

    if (filters?.assignedDoerId)
      tasks = tasks.filter((t) => t.assignedDoerId === filters.assignedDoerId);
    if (filters?.status) tasks = tasks.filter((t) => t.status === filters.status);
    if (filters?.priority) tasks = tasks.filter((t) => t.priority === filters.priority);
    if (filters?.department) tasks = tasks.filter((t) => t.department === filters.department);

    return tasks;
  },

  /** TASKLIST joined with DOERLIST — what the public task-listing endpoints return. */
  async list(filters?: {
    assignedDoerId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    department?: string;
  }): Promise<TaskWithDoer[]> {
    const [tasks, doers, revisions] = await Promise.all([
      this.listRaw(filters),
      usersService.list(),
      // Revisions overwrite a task's Due Date in place, so the original
      // deadline only survives in this history — joined here so every consumer
      // sees the same "planned" date the scoring engine uses.
      revisionsService.listAll().catch(() => []),
    ]);
    const doerMap = new Map(doers.map((d) => [d.id, d]));
    const originalDueDates = buildOriginalDueDates(revisions);

    return tasks.map((task) => ({
      ...task,
      originalDueDate: originalDueDates.get(task.id) || task.dueDate,
      doer: doerMap.has(task.assignedDoerId) ? toDoerSummary(doerMap.get(task.assignedDoerId)!) : null,
    }));
  },

  async getById(id: string): Promise<TaskWithDoer> {
    const record = await dataService.findById(entity, id);
    if (!record) throw AppError.notFound(`Task "${id}" not found`);
    const task = toTask(record);

    let doer: DoerSummary | null = null;
    if (task.assignedDoerId) {
      const user = await usersService.getById(task.assignedDoerId).catch(() => null);
      doer = user ? toDoerSummary(user) : null;
    }

    const history = await revisionsService.listByTaskId(id).catch(() => []);
    const originalDueDate = buildOriginalDueDates(history).get(id) || task.dueDate;

    return { ...task, originalDueDate, doer };
  },

  async create(input: {
    title: string;
    description: string;
    assignedDoerId: string;
    priority: TaskPriority;
    dueDate: string;
    department: string;
    createdBy: string;
    listId?: string;
    repeatType?: string;
    repeatValue?: string;
  }): Promise<Task> {
    const doer = await requireDoer(input.assignedDoerId);

    const now = formatTimestamp();
    const record: SheetRecord = {
      "Task ID": generateUuid(),
      "List ID": input.listId || "",
      Title: input.title,
      Description: input.description,
      "Assigned Doer ID": input.assignedDoerId,
      "Doer Name": doer.name,
      Priority: input.priority,
      "Due Date": input.dueDate,
      Status: "Pending",
      "Revision Date": "",
      "Revision Count": "0",
      Department: input.department,
      CreatedBy: input.createdBy,
      CreatedAt: now,
      UpdatedAt: now,
      "Repeat Type": input.repeatType || "None",
      "Repeat Value": input.repeatValue || "",
    };

    const saved = await dataService.append(entity, record);
    const task = toTask(saved);

    await activityService.log({
      user: input.createdBy,
      action: "Created",
      task: task.title,
      detail: `Assigned to ${doer.name}, due ${input.dueDate}`,
    });

    if (input.assignedDoerId !== input.createdBy) {
      pushService.notify([input.assignedDoerId], {
        title: "New task",
        body: `${task.title} · due ${input.dueDate}`,
        url: "/",
      });
    }

    return task;
  },

  async update(
    id: string,
    updates: Partial<
      Pick<
        Task,
        "title" | "description" | "assignedDoerId" | "priority" | "dueDate" | "status" | "department" | "listId" | "repeatType" | "repeatValue"
      >
    >,
    actorUserId: string
  ): Promise<Task> {
    const patch: Partial<SheetRecord> = { UpdatedAt: formatTimestamp() };
    // Edit forms resend the doer unchanged, so only a real change is a reassignment worth a notification.
    const previousDoerId =
      updates.assignedDoerId !== undefined
        ? ((await dataService.findById(entity, id))?.["Assigned Doer ID"] ?? "")
        : undefined;
    if (updates.listId !== undefined) patch["List ID"] = updates.listId;
    if (updates.assignedDoerId !== undefined) {
      const doer = await requireDoer(updates.assignedDoerId);
      patch["Assigned Doer ID"] = updates.assignedDoerId;
      patch["Doer Name"] = doer.name; // keep the readable column in sync
    }
    if (updates.title !== undefined) patch["Title"] = updates.title;
    if (updates.description !== undefined) patch["Description"] = updates.description;
    if (updates.priority !== undefined) patch["Priority"] = updates.priority;
    if (updates.dueDate !== undefined) patch["Due Date"] = updates.dueDate;
    if (updates.status !== undefined) patch["Status"] = updates.status;
    if (updates.department !== undefined) patch["Department"] = updates.department;
    if (updates.repeatType !== undefined) patch["Repeat Type"] = updates.repeatType;
    if (updates.repeatValue !== undefined) patch["Repeat Value"] = updates.repeatValue;

    const saved = await dataService.updateById(entity, id, patch);
    const task = toTask(saved);

    await activityService.log({
      user: actorUserId,
      action: updates.status ? `Marked ${updates.status}` : "Updated",
      task: task.title,
      detail: updates.status ? `Status set to ${updates.status}` : "Task details updated",
    });

    if (
      updates.assignedDoerId &&
      updates.assignedDoerId !== previousDoerId &&
      updates.assignedDoerId !== actorUserId
    ) {
      pushService.notify([updates.assignedDoerId], {
        title: "Task assigned to you",
        body: `${task.title}${task.dueDate ? ` · due ${task.dueDate}` : ""}`,
        url: "/",
      });
    }

    return task;
  },

  /**
   * Rolls a recurring task's own row forward to today instead of spawning a
   * new row — a repeating task is one durable record whose Due Date advances
   * each cycle. Creating a fresh row per occurrence (the old behavior) left
   * the original template sitting in the list forever, showing up alongside
   * every day's freshly generated copy as duplicate-looking entries.
   */
  async advanceRecurring(id: string, dueDate: string): Promise<Task> {
    const saved = await dataService.updateById(entity, id, {
      "Due Date": dueDate,
      Status: "Pending",
      "Revision Date": "",
      "Revision Count": "0",
      UpdatedAt: formatTimestamp(),
    });
    return toTask(saved);
  },

  async remove(id: string, actorUserId: string): Promise<void> {
    const task = await this.getById(id);
    await dataService.deleteById(entity, id);
    await activityService.log({
      user: actorUserId,
      action: "Deleted",
      task: task.title,
      detail: "Task removed",
    });
  },

  /** Permanently deletes every task whose Status is "Completed" — used for a Team Performance reset. Irreversible. */
  async removeCompleted(): Promise<number> {
    return dataService.deleteWhere(entity, "Status", "Completed");
  },

  /**
   * Revision workflow: a due date can't be met, so the doer requests a new
   * date with a reason. The full old→new record is appended to the
   * Revisions sheet (never overwritten), and the task's own "Revision
   * Date"/"Revision Count" are bumped so dashboard filtering stays O(1)
   * without needing to scan history.
   */
  async revise(
    id: string,
    input: { newDueDate: string; reason: string; comment: string },
    actorUserId: string
  ): Promise<Task> {
    const existing = await this.getById(id);
    const oldDueDate = existing.dueDate;
    const today = todayIso();

    const saved = await dataService.updateById(entity, id, {
      "Due Date": input.newDueDate,
      "Revision Date": today,
      "Revision Count": String(existing.revisionCount + 1),
      UpdatedAt: formatTimestamp(),
    });
    const task = toTask(saved);

    await Promise.all([
      revisionsService.record({
        taskId: task.id,
        oldDueDate,
        newDueDate: input.newDueDate,
        reason: input.reason,
        comment: input.comment,
        revisedBy: actorUserId,
      }),
      activityService.log({
        user: actorUserId,
        action: "Revised",
        task: task.title,
        detail: `Due date ${oldDueDate} → ${input.newDueDate} (${input.reason})`,
      }),
    ]);

    return task;
  },

  async getRevisionHistory(id: string) {
    await this.getById(id); // 404s if the task doesn't exist
    return revisionsService.listByTaskId(id);
  },

  async getOverdue(today = todayIso()): Promise<Task[]> {
    const all = await this.listRaw();
    return all.filter(
      (t) => isBeforeToday(t.dueDate, today) && t.status !== "Completed" && t.status !== "Cancelled"
    );
  },

  async getDueToday(today = todayIso()): Promise<Task[]> {
    const all = await this.listRaw();
    return all.filter((t) => isToday(t.dueDate, today) && t.status !== "Cancelled");
  },

  async getUpcoming(days = 3, today = todayIso()): Promise<Task[]> {
    const all = await this.listRaw();
    return all.filter(
      (t) => isWithinNextDays(t.dueDate, days, today) && t.status !== "Cancelled"
    );
  },

  async getRevisedToday(today = todayIso()): Promise<Task[]> {
    const all = await this.listRaw();
    return all.filter((t) => t.revisionDate === today);
  },
};
