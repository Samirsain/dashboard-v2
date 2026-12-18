export type UserRole = "MD" | "PC" | "Doer";
export type UserStatus = "Active" | "Inactive";

export interface Doer {
  id: string;
  employeeCode: string;
  name: string;
  mobile: string;
  email: string;
  department: string;
  role: UserRole;
  status: UserStatus;
  isAttendanceManager: boolean;
  /** Assistant admin: full admin access except deleting doers or tasks. */
  isAssistant: boolean;
  /**
   * Per-PC permission toggles for the four capabilities that otherwise stay
   * MD-only — set from the "PC Management" column in Settings. Meaningless
   * for MD (already has everything) and for a plain Doer.
   */
  canDeleteTask: boolean;
  canManageDoers: boolean;
  canViewTeamPerformance: boolean;
  canEditAttendance: boolean;
  /**
   * These three default TRUE — every PC already had them unconditionally, so
   * this just makes them revocable per PC rather than granting anything new.
   */
  canAccessAllTasks: boolean;
  canAccessInventory: boolean;
  canManageWorkflow: boolean;
  canManageForms: boolean;
  canManageMasterSheet: boolean;
  createdAt: string;
}

export type AttendanceStatus = "Present" | "Late" | "Half Day" | "Absent" | "Leave" | "Pending Checkout";

/** One row per employee per day, marked by the Attendance Manager (or Admin). */
export interface Attendance {
  id: string;
  employeeId: string;
  date: string;
  checkIn: string;
  checkOut: string;
  status: AttendanceStatus | "";
  lateMinutes: number;
  workingMinutes: number;
  earlyExitMinutes: number;
  remarks: string;
  markedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceDayRow {
  employee: Doer;
  attendance: Attendance | null;
}

export type AttendanceRosterEmployee = Pick<Doer, "id" | "name" | "department" | "employeeCode"> & {
  hiddenFromAttendance: boolean;
};

export interface AttendanceRangeRow {
  employee: Doer;
  counts: Record<AttendanceStatus, number>;
  /** The actual dates behind each count, so a count can be clicked open. */
  dates: Record<AttendanceStatus, string[]>;
  totalMarked: number;
}

/** One employee who checked in and never checked out — see GET /attendance/alerts. */
export interface CheckoutAlert {
  employee: Doer;
  attendance: Attendance;
  /** How long they have been "in" with no "out", in minutes. */
  elapsedMinutes: number;
}

export interface CheckoutAlertResponse {
  /** Hours without a check-out before a row becomes an alert (server policy). */
  thresholdHours: number;
  alerts: CheckoutAlert[];
}

/** A row in the Master Sheet — free-form documentation of a list/system. */
export interface MasterSheetRow {
  id: string;
  code: string;
  name: string;
  type: string;
  description: string;
  date: string;
  videos: string;
  pc: string;
  ps: string;
  access: string;
  link: string;
  createdAt: string;
}

/** A registered Google Form — points at the Sheet its responses land in. */
export interface FormConfig {
  id: string;
  name: string;
  spreadsheetId: string;
  sheetName: string;
  /** The shareable Google Form URL (for copying/sending) — separate from the response Sheet. */
  formLink: string;
  /** Set = entries are kept in the dashboard's own database with these fields; empty = read from the Google Sheet. */
  fields: Array<{ label: string; required: boolean }>;
  /** Doer IDs granted access to this form's responses. Admin always sees everything. */
  memberIds: string[];
  createdAt: string;
}

/** A form's responses, read live from its linked Google Sheet. */
export interface FormResponses {
  headers: string[];
  rows: Array<{ row: number; data: Record<string, string> }>;
}

export type FormResponseStatusValue = "" | "Working" | "Complete";
/** Row number (in the sheet) -> its dashboard-only Working/Complete status. */
export type FormResponseStatusMap = Record<number, FormResponseStatusValue>;

export type TaskPriority = "Low" | "Normal" | "Urgent" | "Critical";
export type TaskStatus = "Pending" | "In Progress" | "Completed" | "Cancelled";
export type RepeatType = "None" | "Daily" | "Weekly" | "Monthly (By Date)" | "Monthly (By Day)";
export type ChecklistInstanceStatus = "Pending" | "Completed";

export interface ChecklistTemplate {
  id: string;
  listId: string;
  taskName: string;
  assignedDoerId: string;
  frequency: string;
  frequencyValue: string;
  status: string;
  createdAt: string;
}

export interface ChecklistInstance {
  id: string;
  templateId: string;
  taskName: string;
  date: string;
  assignedDoerId: string;
  status: ChecklistInstanceStatus;
  completedBy: string;
  completedAt: string;
  doer?: DoerSummary | null;
}

export interface DoerSummary {
  id: string;
  name: string;
  mobile: string;
  email: string;
  department: string;
  role: UserRole;
}

export type ListType = "task" | "checklist";

export interface List {
  id: string;
  name: string;
  type: ListType;
  memberIds: string[];
  createdAt: string;
}

export interface Task {
  id: string;
  listId: string;
  title: string;
  description: string;
  assignedDoerId: string;
  /**
   * Name of the doer at assignment time, stored on the task. Outlives the
   * doer's account, so an orphaned task can still say who used to own it.
   */
  doerName: string;
  priority: TaskPriority;
  /** The CURRENT deadline — rewritten in place by every revision. */
  dueDate: string;
  /**
   * The deadline the task was first committed to, recovered from its oldest
   * revision. Equals `dueDate` when never revised. Shown as "Planned Date" and
   * used by scoring, so a task revised five times can't read as on time.
   */
  originalDueDate: string;
  status: TaskStatus;
  revisionDate: string;
  revisionCount: number;
  department: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  repeatType: RepeatType;
  repeatValue: string;
  /** Null when the assigned doer's account no longer exists — an orphaned task. */
  doer: DoerSummary | null;
}

/**
 * Unfinished work whose assigned doer has been deleted. `assignedDoerId` still
 * points at the removed account, so nobody is scored for it and it falls out of
 * every doer-scoped view until it's reassigned.
 *
 * Only ever true because a DOER was deleted. Deleting a task removes its row
 * outright, so a deleted task can't surface here at all. Completed and
 * Cancelled tasks are excluded too: finished work needs no new owner, and
 * Cancelled is this app's soft-delete — neither should raise a "reassign me"
 * flag.
 */
export function isOrphanedTask(task: Task): boolean {
  if (task.status === "Completed" || task.status === "Cancelled") return false;
  return !!task.assignedDoerId && task.doer === null;
}

export interface DashboardSummary {
  totalTasks: number;
  pending: number;
  completed: number;
  overdue: number;
  todaysTasks: number;
  todaysRevisions: number;
  urgent: number;
  critical: number;
  checklistToday: number;
  upcoming: number;
}

export interface UserWiseTaskStat {
  doerId: string;
  doerName: string;
  total: number;
  pending: number;
  completed: number;
  overdue: number;
}

export interface DepartmentWiseTaskStat {
  department: string;
  total: number;
  pending: number;
  completed: number;
  overdue: number;
}

export interface FullDashboard {
  summary: DashboardSummary;
  breakdowns: {
    userWiseTasks: UserWiseTaskStat[];
    departmentWiseTasks: DepartmentWiseTaskStat[];
  };
  sections: {
    todaysTasks: Task[];
    urgentTasks: Task[];
    criticalTasks: Task[];
    overdueTasks: Task[];
    upcomingTasks: Task[];
    revisionTodayTasks: Task[];
    checklistToday: unknown[];
    completedToday: Task[];
    activityTimeline: ActivityLog[];
  };
}

export interface ActivityLog {
  id: string;
  user: string;
  action: string;
  task: string;
  date: string;
  time: string;
  details: string;
}

// ---- Workflow Monitoring System (WFMS) ------------------------------------

export interface WorkflowStep {
  id: string;
  templateId: string;
  stepNo: number;
  what: string;
  doerId: string;
  how: string;
  tat: string;
}

export type WorkflowFieldType = "text" | "number" | "date";

/** One piece of data a template's runs carry — the template names it. */
export interface WorkflowTemplateField {
  id: string;
  templateId: string;
  fieldNo: number;
  label: string;
  type: WorkflowFieldType;
}

/** A filled-in field on a run — label stored with the value so it stays readable. */
export interface WorkflowFieldValue {
  label: string;
  value: string;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  createdAt: string;
  steps: WorkflowStep[];
  fields: WorkflowTemplateField[];
}

export type WorkflowInstanceStatus = "Active" | "Complete";

export interface WorkflowInstance {
  id: string;
  templateId: string;
  title: string;
  details: string;
  fieldValues: WorkflowFieldValue[];
  startedAt: string;
  status: WorkflowInstanceStatus;
  requestedBy: string;
}

export type WorkflowStepStatus = "Pending" | "Active" | "Complete" | "Blocked" | "Overdue";

export interface WorkflowStepEvent {
  id: string;
  instanceId: string;
  stepNo: number;
  what: string;
  doerId: string;
  how: string;
  tat: string;
  planned: string;
  actual: string;
  status: WorkflowStepStatus;
  reworkCount: number;
  /** Why this step was sent back, if it was. Set on the step that got reopened. */
  rejectReason: string;
}

// ---- Help Ticket System --------------------------------------------------

export type TicketStatus = "Pending" | "Waiting for Employee" | "Reopened" | "Completed";
export type TicketPriority = "Low" | "Medium" | "High" | "Urgent";

export interface Ticket {
  id: string;
  employee_id: string;
  employee_name: string;
  /** Who this ticket was raised with — always an MD or PC. Empty on pre-routing tickets. */
  assigned_to_id: string;
  assigned_to_name: string;
  department: string;
  title: string;
  description: string;
  solution_option1: string;
  solution_option2: string;
  blanket_required: string;
  priority: TicketPriority;
  attachment_url: string;
  status: TicketStatus;
  solution: string;
  solution_type: string;
  created_at: string;
  updated_at: string;
}

export interface TicketDashboardStats {
  total: number;
  pending: number;
  waiting: number;
  reopened: number;
  completedToday: number;
}

// ---- Leave & Holidays ------------------------------------------------------

/** A company holiday. Mirrors backend/src/types/index.ts. */
export interface Holiday {
  date: string; // YYYY-MM-DD
  name: string;
}

export type LeaveType = "Full Day" | "Half Day";
export type LeaveStatus = "Pending" | "Approved" | "Rejected";

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  fromDate: string;
  toDate: string;
  type: LeaveType;
  reason: string;
  status: LeaveStatus;
  decidedBy: string;
  decidedByName: string;
  decidedAt: string;
  decisionNote: string;
  createdAt: string;
}

// ---- IMS (Inventory Management System) ------------------------------------

export interface ImsItem {
  id: string;
  skuCode: string;
  itemName: string;
  category: string;
  avgDailyConsumption: number;
  leadTime: number;
  safetyFactor: number;
  moq: number;
  baseMaxLevel: number;
  effectiveMaxLevel: number;
  materialInTransit: number;
  createdAt: string;
  updatedAt: string;
}

export type ImsDirection = "In" | "Out";

export interface ImsTransaction {
  id: string;
  skuCode: string;
  direction: ImsDirection;
  date: string;
  quantity: number;
  timestamp: string;
  createdBy: string;
}

export interface ImsStockLedger {
  dates: string[];
  rows: Array<{
    skuCode: string;
    itemName: string;
    maxLevel: number;
    materialInTransit: number;
    closingStock: number;
    byDate: Record<string, number>;
  }>;
}

export interface ImsReorderRow {
  skuCode: string;
  itemName: string;
  category: string;
  moq: number;
  baseMaxLevel: number;
  safetyFactor: number;
  effectiveMaxLevel: number;
  closingStock: number;
  materialInTransit: number;
  reorderQty: number;
}

// ---- DGMAX Negative Performance Scoring System Types ----------------------
// green = On Time, yellow = Late Done, red = Not Done, pending = not yet due.

export type TaskScoreCategory = "Green" | "Yellow" | "Red" | "Pending";

export interface DgmaxEmployeeSummary {
  doerId: string;
  doerName: string;
  department: string;
  assignedTasks: number;
  completedTasks: number;
  greenCount: number;
  yellowCount: number;
  redCount: number;
  pendingCount: number;
  revisionCount: number;
  taskScore: number;

  assignedChecklists: number;
  completedChecklists: number;
  checklistGreenCount: number;
  checklistYellowCount: number;
  checklistRedCount: number;
  checklistPendingCount: number;
  checklistScore: number;

  negativeScore: number;
  performanceScore: number;
}

export interface DgmaxWeeklySummary {
  weekLabel: string;
  fromDate: string;
  toDate: string;
  lateDoneWeight: number;
  revisionPenaltyPct: number;
  summaries: DgmaxEmployeeSummary[];
  totals: {
    assigned: number;
    completed: number;
    green: number;
    yellow: number;
    red: number;
    pending: number;
    /** Team average of the final (negative) score, 0 down to -100. */
    negativeScore: number;
    /** Same team average on the 0-100 scale. */
    performanceScore: number;
  };
}


