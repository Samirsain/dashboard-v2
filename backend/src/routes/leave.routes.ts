import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { ok, created } from "../utils/response";
import { validate } from "../middleware/validate.middleware";
import { requireAuth } from "../middleware/auth.middleware";
import { requirePermission } from "../middleware/role.middleware";
import { canEditAttendance } from "../utils/access";
import { holidaysService } from "../services/holidays.service";
import { leaveService, canApproveLeave } from "../services/leave.service";
import { idParamSchema } from "../validation/user.schema";
import {
  createLeaveSchema,
  decideLeaveSchema,
  holidayParamSchema,
  holidaySchema,
  type CreateLeaveInput,
  type DecideLeaveInput,
  type HolidayInput,
} from "../validation/leave.schema";

const router = Router();

router.use(requireAuth);

// ---- Holidays: everyone reads them; MD (or a PC with Edit Attendance) sets them.
router.get(
  "/holidays",
  asyncHandler(async (_req, res) => {
    ok(res, await holidaysService.list());
  })
);
router.post(
  "/holidays",
  requirePermission(canEditAttendance, "Only the MD (or a PC with Edit Attendance) can set holidays."),
  validate({ body: holidaySchema }),
  asyncHandler(async (req, res) => {
    const { date, name } = req.body as HolidayInput;
    created(res, await holidaysService.add(date, name));
  })
);
router.delete(
  "/holidays/:date",
  requirePermission(canEditAttendance, "Only the MD (or a PC with Edit Attendance) can remove holidays."),
  validate({ params: holidayParamSchema }),
  asyncHandler(async (req, res) => {
    await holidaysService.remove(req.params.date as string);
    ok(res, { deleted: true });
  })
);

// ---- Leave requests: anyone applies for themselves; approvers decide.
router.get(
  "/requests",
  asyncHandler(async (req, res) => {
    ok(res, await leaveService.list(req.user!));
  })
);
router.post(
  "/requests",
  validate({ body: createLeaveSchema }),
  asyncHandler(async (req, res) => {
    created(res, await leaveService.create(req.user!, req.body as CreateLeaveInput));
  })
);
router.post(
  "/requests/:id/decision",
  requirePermission(canApproveLeave, "Only the MD (or a PC with Edit Attendance) can approve leave."),
  validate({ params: idParamSchema, body: decideLeaveSchema }),
  asyncHandler(async (req, res) => {
    const { status, note } = req.body as DecideLeaveInput;
    ok(res, await leaveService.decide(req.params.id as string, req.user!, status, note));
  })
);
router.delete(
  "/requests/:id",
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    await leaveService.cancel(req.params.id as string, req.user!);
    ok(res, { deleted: true });
  })
);

export default router;
