import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { ok } from "../utils/response";
import { requireCronToken } from "../middleware/auth.middleware";
import { runBackupJob } from "../scheduler/backupJob";

const router = Router();

/**
 * Manually trigger a Supabase -> Google Sheets backup. Meant to be called by an
 * external scheduler (e.g. a free GitHub Actions cron) so backups stay reliable
 * even when the in-process node-cron can't run because a free-tier host has
 * spun the server down — the incoming request wakes it and runs the backup.
 * Auth: BACKUP_TOKEN, see requireCronToken.
 */
router.post(
  "/run",
  requireCronToken,
  asyncHandler(async (_req, res) => {
    ok(res, await runBackupJob());
  })
);

export default router;
