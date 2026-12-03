import bcrypt from "bcryptjs";
import { sheetsConfig } from "../config/sheets.config";
import { dataService, type SheetRecord } from "./data.service";
import { generateId } from "../utils/id";
import { todayIso } from "../utils/date";
import { AppError } from "../utils/AppError";
import type { User, UserRole, UserStatus, UserWithSecrets } from "../types";

/** DOERLIST — master employee table. `id` here is the Doer ID (idColumn). */
const entity = sheetsConfig.users;

function toUser(record: SheetRecord): User {
  return {
    id: record["Doer ID"] ?? "",
    employeeCode: record["Employee Code"] ?? "",
    name: record["Name"] ?? "",
    mobile: record["Mobile"] ?? "",
    email: record["Email"] ?? "",
    department: record["Department"] ?? "",
    role: (record["Role"] as UserRole) || "Doer",
    status: (record["Status"] as UserStatus) || "Active",
    canViewAll: (record["Can View All"] ?? "").toLowerCase() === "true",
    isAttendanceManager: (record["Is Attendance Manager"] ?? "").toLowerCase() === "true",
    hiddenFromAttendance: (record["Hidden From Attendance"] ?? "").toLowerCase() === "true",
    isAssistant: (record["Is Assistant"] ?? "").toLowerCase() === "true",
    canDeleteTask: (record["Can Delete Task"] ?? "").toLowerCase() === "true",
    canManageDoers: (record["Can Manage Doers"] ?? "").toLowerCase() === "true",
    canViewTeamPerformance: (record["Can View Team Performance"] ?? "").toLowerCase() === "true",
    canEditAttendance: (record["Can Edit Attendance"] ?? "").toLowerCase() === "true",
    canAccessAllTasks: (record["Can Access All Tasks"] ?? "").toLowerCase() === "true",
    canAccessInventory: (record["Can Access Inventory"] ?? "").toLowerCase() === "true",
    canManageWorkflow: (record["Can Manage Workflow"] ?? "").toLowerCase() === "true",
    canManageForms: (record["Can Manage Forms"] ?? "").toLowerCase() === "true",
    canManageMasterSheet: (record["Can Manage Master Sheet"] ?? "").toLowerCase() === "true",
    createdAt: record["CreatedAt"] ?? "",
  };
}

function toUserWithSecrets(record: SheetRecord): UserWithSecrets {
  return { ...toUser(record), passwordHash: record["PasswordHash"] ?? "" };
}

/**
 * requireAuth re-reads the caller's row on every request so role changes
 * apply at once — but that read sits in front of every single API call, and
 * the dashboard alone fires ten of them per load. So it's memoised briefly,
 * and identical lookups in flight share one query. Any change to a doer made
 * through this API (role, permissions, status, delete) drops their entry, so
 * it still applies on the very next request; only an edit made directly in
 * the database waits out the TTL.
 */
const AUTH_TTL_MS = 10_000;
const authCache = new Map<string, { at: number; user: Promise<User> }>();

export const usersService = {
  /** getById for the auth middleware: cached for AUTH_TTL_MS, see above. */
  getForAuth(id: string): Promise<User> {
    const hit = authCache.get(id);
    if (hit && Date.now() - hit.at < AUTH_TTL_MS) return hit.user;
    const user = this.getById(id);
    authCache.set(id, { at: Date.now(), user });
    user.catch(() => {
      if (authCache.get(id)?.user === user) authCache.delete(id);
    });
    return user;
  },

  async list(): Promise<User[]> {
    const records = await dataService.findAll(entity);
    return records.map(toUser);
  },

  async getById(id: string): Promise<User> {
    const record = await dataService.findById(entity, id);
    if (!record) throw AppError.notFound(`Doer "${id}" not found in DOERLIST`);
    return toUser(record);
  },

  /** True if `id` exists in DOERLIST — used to validate Assigned Doer ID on tasks. */
  async exists(id: string): Promise<boolean> {
    const record = await dataService.findById(entity, id);
    return record !== null;
  },

  async findByEmail(email: string): Promise<UserWithSecrets | null> {
    const records = await dataService.findAll(entity);
    const match = records.find(
      (r) => (r["Email"] ?? "").toLowerCase() === email.toLowerCase()
    );
    return match ? toUserWithSecrets(match) : null;
  },

  /** Login lookup: `identifier` may be either an Email or an Employee Code (e.g. "EM01"). */
  async findByIdentifier(identifier: string): Promise<UserWithSecrets | null> {
    const records = await dataService.findAll(entity);
    const needle = identifier.trim().toLowerCase();
    const match = records.find(
      (r) =>
        (r["Email"] ?? "").toLowerCase() === needle ||
        (r["Employee Code"] ?? "").toLowerCase() === needle
    );
    return match ? toUserWithSecrets(match) : null;
  },

  async create(input: {
    name: string;
    mobile: string;
    email: string;
    department: string;
    role: UserRole;
    status: UserStatus;
    password: string;
    employeeCode?: string;
  }): Promise<User> {
    const existing = await this.findByEmail(input.email);
    if (existing) throw AppError.conflict(`A doer with email "${input.email}" already exists`);

    const passwordHash = await bcrypt.hash(input.password, 10);
    const record: SheetRecord = {
      "Doer ID": generateId("USR"),
      "Employee Code": input.employeeCode ?? "",
      Name: input.name,
      Mobile: input.mobile,
      Email: input.email,
      Department: input.department,
      Role: input.role,
      Status: input.status,
      "Can View All": "false",
      "Is Attendance Manager": "false",
      "Is Assistant": "false",
      "Can Delete Task": "false",
      "Can Manage Doers": "false",
      "Can View Team Performance": "false",
      "Can Edit Attendance": "false",
      "Can Access All Tasks": "true",
      "Can Access Inventory": "true",
      "Can Manage Workflow": "true",
      "Can Manage Forms": "true",
      "Can Manage Master Sheet": "true",
      PasswordHash: passwordHash,
      CreatedAt: todayIso(),
    };

    const saved = await dataService.append(entity, record);
    return toUser(saved);
  },

  async update(
    id: string,
    updates: Partial<
      Pick<
        User,
        | "name"
        | "mobile"
        | "email"
        | "department"
        | "role"
        | "status"
        | "employeeCode"
        | "isAttendanceManager"
        | "hiddenFromAttendance"
        | "isAssistant"
        | "canDeleteTask"
        | "canManageDoers"
        | "canViewTeamPerformance"
        | "canEditAttendance"
        | "canAccessAllTasks"
        | "canAccessInventory"
        | "canManageWorkflow"
        | "canManageForms"
        | "canManageMasterSheet"
      >
    >
  ): Promise<User> {
    const patch: Partial<SheetRecord> = {};
    if (updates.name !== undefined) patch["Name"] = updates.name;
    if (updates.mobile !== undefined) patch["Mobile"] = updates.mobile;
    if (updates.email !== undefined) patch["Email"] = updates.email;
    if (updates.department !== undefined) patch["Department"] = updates.department;
    if (updates.role !== undefined) patch["Role"] = updates.role;
    if (updates.status !== undefined) patch["Status"] = updates.status;
    if (updates.employeeCode !== undefined) patch["Employee Code"] = updates.employeeCode;
    if (updates.isAttendanceManager !== undefined)
      patch["Is Attendance Manager"] = String(updates.isAttendanceManager);
    if (updates.hiddenFromAttendance !== undefined)
      patch["Hidden From Attendance"] = String(updates.hiddenFromAttendance);
    if (updates.isAssistant !== undefined)
      patch["Is Assistant"] = String(updates.isAssistant);
    if (updates.canDeleteTask !== undefined)
      patch["Can Delete Task"] = String(updates.canDeleteTask);
    if (updates.canManageDoers !== undefined)
      patch["Can Manage Doers"] = String(updates.canManageDoers);
    if (updates.canViewTeamPerformance !== undefined)
      patch["Can View Team Performance"] = String(updates.canViewTeamPerformance);
    if (updates.canEditAttendance !== undefined)
      patch["Can Edit Attendance"] = String(updates.canEditAttendance);
    if (updates.canAccessAllTasks !== undefined)
      patch["Can Access All Tasks"] = String(updates.canAccessAllTasks);
    if (updates.canAccessInventory !== undefined)
      patch["Can Access Inventory"] = String(updates.canAccessInventory);
    if (updates.canManageWorkflow !== undefined)
      patch["Can Manage Workflow"] = String(updates.canManageWorkflow);
    if (updates.canManageForms !== undefined)
      patch["Can Manage Forms"] = String(updates.canManageForms);
    if (updates.canManageMasterSheet !== undefined)
      patch["Can Manage Master Sheet"] = String(updates.canManageMasterSheet);

    const saved = await dataService.updateById(entity, id, patch);
    authCache.delete(id);
    return toUser(saved);
  },

  async remove(id: string): Promise<void> {
    await dataService.deleteById(entity, id);
    authCache.delete(id);
  },

  /**
   * Admin-only password reset. There's no "view password" — bcrypt hashes
   * aren't reversible, and storing plaintext would be a real security hole —
   * so the only supported flow is setting a brand new one.
   */
  async resetPassword(id: string, newPassword: string): Promise<void> {
    const exists = await this.exists(id);
    if (!exists) throw AppError.notFound(`Doer "${id}" not found in DOERLIST`);
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await dataService.updateById(entity, id, { PasswordHash: passwordHash });
  },

  async verifyPassword(user: UserWithSecrets, password: string): Promise<boolean> {
    if (!user.passwordHash) return false;
    return bcrypt.compare(password, user.passwordHash);
  },
};
