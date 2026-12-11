import { Router } from "express";
import authRoutes from "./auth.routes";
import usersRoutes from "./users.routes";
import tasksRoutes from "./tasks.routes";
import checklistRoutes from "./checklist.routes";
import dashboardRoutes from "./dashboard.routes";
import activityRoutes from "./activity.routes";
import listsRoutes from "./lists.routes";
import workflowRoutes from "./workflow.routes";
import masterSheetRoutes from "./masterSheet.routes";
import formConfigRoutes from "./formConfig.routes";
import backupRoutes from "./backup.routes";
import ticketRoutes from "./ticket.routes";
import attendanceRoutes from "./attendance.routes";
import imsRoutes from "./ims.routes";
import performanceRoutes from "./performance.routes";
import leaveRoutes from "./leave.routes";
import notificationsRoutes from "./notifications.routes";
import { hasGoogleCredentials, hasPushCredentials, hasSupabaseCredentials } from "../config/env";

const router = Router();

router.get("/health", (_req, res) => {
  res.json({
    success: true,
    data: {
      status: "ok",
      database: hasSupabaseCredentials() ? "supabase" : "unconfigured",
      supabaseConfigured: hasSupabaseCredentials(),
      googleSheetsBackupConfigured: hasGoogleCredentials(),
      pushConfigured: hasPushCredentials(),
      time: new Date().toISOString(),
    },
  });
});

router.use("/auth", authRoutes);
router.use("/users", usersRoutes);
router.use("/tasks", tasksRoutes);
router.use("/checklist", checklistRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/activity", activityRoutes);
router.use("/lists", listsRoutes);
router.use("/workflow", workflowRoutes);
router.use("/master-sheet", masterSheetRoutes);
router.use("/forms", formConfigRoutes);
router.use("/backup", backupRoutes);
router.use("/tickets", ticketRoutes);
router.use("/attendance", attendanceRoutes);
router.use("/ims", imsRoutes);
router.use("/performance", performanceRoutes);
router.use("/leave", leaveRoutes);
router.use("/notifications", notificationsRoutes);

export default router;
