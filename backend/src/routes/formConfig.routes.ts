import { Router } from "express";
import { formConfigController } from "../controllers/formConfig.controller";
import { validate } from "../middleware/validate.middleware";
import { requireAuth } from "../middleware/auth.middleware";
import { requirePermission } from "../middleware/role.middleware";
import { canManageForms } from "../utils/access";
import { idParamSchema } from "../validation/user.schema";
import { createFormConfigSchema, updateFormMembersSchema } from "../validation/formConfig.schema";
import { formEntrySchema } from "../validation/formEntry.schema";
import { setFormResponseStatusSchema, rowParamSchema } from "../validation/formResponseStatus.schema";

const router = Router();

router.use(requireAuth);

// Reading forms/responses is scoped per-user in the service (a doer only
// sees forms they've been granted access to; Admin sees all). Registering,
// removing, managing access, and setting a response's Working/Complete
// status are all Admin-only.
router.get("/", formConfigController.list);
router.get("/service-account", formConfigController.serviceAccount);
router.get("/:id/responses", validate({ params: idParamSchema }), formConfigController.responses);
// Entries of forms kept in the dashboard. Anyone with access to the form can
// add one (as they could through the Google Form); only managers edit/delete.
router.post("/:id/entries", validate({ params: idParamSchema, body: formEntrySchema }), formConfigController.createEntry);
router.patch(
  "/:id/entries/:row",
  requirePermission(canManageForms),
  validate({ params: rowParamSchema, body: formEntrySchema }),
  formConfigController.updateEntry
);
router.delete(
  "/:id/entries/:row",
  requirePermission(canManageForms),
  validate({ params: rowParamSchema }),
  formConfigController.removeEntry
);
router.get("/:id/statuses", validate({ params: idParamSchema }), formConfigController.statuses);
router.patch(
  "/:id/statuses/:row",
  requirePermission(canManageForms),
  validate({ params: rowParamSchema, body: setFormResponseStatusSchema }),
  formConfigController.setStatus
);
router.post(
  "/",
  requirePermission(canManageForms),
  validate({ body: createFormConfigSchema }),
  formConfigController.create
);
router.patch(
  "/:id/members",
  requirePermission(canManageForms),
  validate({ params: idParamSchema, body: updateFormMembersSchema }),
  formConfigController.updateMembers
);
router.delete(
  "/:id",
  requirePermission(canManageForms),
  validate({ params: idParamSchema }),
  formConfigController.remove
);

export default router;
