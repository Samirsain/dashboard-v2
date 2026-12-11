import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";
import { asyncHandler } from "../utils/asyncHandler";
import { usersService } from "../services/users.service";
import type { JwtClaims } from "../types";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: JwtClaims;
    }
  }
}

/**
 * For endpoints an external scheduler (GitHub Actions cron) calls instead of a
 * person: backup and the morning summary. Auth is the shared BACKUP_TOKEN
 * secret, sent as the `x-backup-token` header or `?token=`. Unset = disabled.
 */
export function requireCronToken(req: Request, _res: Response, next: NextFunction): void {
  if (!env.backupToken) {
    next(AppError.serviceUnavailable("Disabled. Set BACKUP_TOKEN to enable it.", "BACKUP_DISABLED"));
    return;
  }
  const provided = (req.header("x-backup-token") ?? "") || (req.query.token as string | undefined) || "";
  if (provided !== env.backupToken) {
    next(AppError.unauthorized("Invalid backup token", "INVALID_BACKUP_TOKEN"));
    return;
  }
  next();
}

/**
 * Verifies the bearer token, then re-reads the doer's row so every permission
 * check downstream (requireRole, canViewAllData, canMarkAttendance, ...) sees
 * the CURRENT role/flags — not whatever they were when the token was issued.
 * Without this, promoting someone to PC (or demoting, or deactivating them) in
 * Settings had no effect until they logged out and back in: the JWT carried
 * the old role for its full 8h lifetime, so the sidebar (which reads the live
 * /auth/me) would show their new access while every API call still enforced
 * the old one — e.g. Inventory visible in the nav but 403ing on click.
 *
 * The lookup is memoised for a few seconds (usersService.getForAuth) since it
 * sits in front of every request; any change to a doer made through the API
 * drops their entry, so role/permission/status edits still apply at once.
 */
export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    next(AppError.unauthorized("Missing or malformed Authorization header"));
    return;
  }

  const token = header.slice("Bearer ".length);
  let claims: JwtClaims;
  try {
    claims = jwt.verify(token, env.jwt.secret) as JwtClaims;
  } catch {
    next(AppError.unauthorized("Invalid or expired token"));
    return;
  }

  let user;
  try {
    user = await usersService.getForAuth(claims.sub);
  } catch {
    next(AppError.unauthorized("Account no longer exists"));
    return;
  }

  if (user.status !== "Active") {
    next(AppError.forbidden("This account is inactive"));
    return;
  }

  req.user = {
    sub: user.id,
    email: user.email,
    employeeCode: user.employeeCode,
    role: user.role,
    canViewAll: user.canViewAll,
    isAttendanceManager: user.isAttendanceManager,
    isAssistant: user.isAssistant,
    canDeleteTask: user.canDeleteTask,
    canManageDoers: user.canManageDoers,
    canViewTeamPerformance: user.canViewTeamPerformance,
    canEditAttendance: user.canEditAttendance,
    canAccessAllTasks: user.canAccessAllTasks,
    canAccessInventory: user.canAccessInventory,
    canManageWorkflow: user.canManageWorkflow,
    canManageForms: user.canManageForms,
    canManageMasterSheet: user.canManageMasterSheet,
  };
  next();
});
