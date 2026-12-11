import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { ok } from "../utils/response";
import { validate } from "../middleware/validate.middleware";
import { requireAuth, requireCronToken } from "../middleware/auth.middleware";
import { pushService } from "../services/push.service";
import { summaryService } from "../services/summary.service";
import {
  pushEndpointSchema,
  pushSubscriptionSchema,
  type PushSubscriptionInput,
} from "../validation/leave.schema";

const router = Router();

// Called by the GitHub Actions cron each working morning (Render's free tier
// sleeps, so the in-process scheduler can't be trusted to be awake for it).
router.post(
  "/daily-summary",
  requireCronToken,
  asyncHandler(async (_req, res) => {
    ok(res, await summaryService.sendMorningSummary());
  })
);

router.use(requireAuth);

/** null when the server has no VAPID keys — the UI then hides the bell. */
router.get(
  "/public-key",
  asyncHandler(async (_req, res) => {
    ok(res, { publicKey: pushService.publicKey() });
  })
);
router.post(
  "/subscribe",
  validate({ body: pushSubscriptionSchema }),
  asyncHandler(async (req, res) => {
    await pushService.subscribe(req.user!.sub, req.body as PushSubscriptionInput);
    ok(res, { subscribed: true });
  })
);
router.post(
  "/unsubscribe",
  validate({ body: pushEndpointSchema }),
  asyncHandler(async (req, res) => {
    await pushService.unsubscribe(req.user!.sub, (req.body as { endpoint: string }).endpoint);
    ok(res, { subscribed: false });
  })
);
router.post(
  "/test",
  asyncHandler(async (req, res) => {
    const delivered = await pushService.send([req.user!.sub], {
      title: "Notifications are on",
      body: "You'll get alerts here for tasks, workflow steps, tickets and leave.",
      url: "/",
    });
    ok(res, { delivered });
  })
);

export default router;
