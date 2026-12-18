import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { ok, created } from "../utils/response";
import { env } from "../config/env";
import { formConfigService } from "../services/formConfig.service";
import { formResponsesService } from "../services/formResponses.service";
import { formResponseStatusService } from "../services/formResponseStatus.service";
import { formEntriesService } from "../services/formEntries.service";
import type { FormEntryInput } from "../validation/formEntry.schema";
import type { CreateFormConfigInput } from "../validation/formConfig.schema";
import type { SetFormResponseStatusInput } from "../validation/formResponseStatus.schema";

/** The service account email a form's Sheet must be shared with. Not secret. */
function resolveServiceAccountEmail(): string {
  if (env.google.serviceAccountEmail) return env.google.serviceAccountEmail;
  if (env.google.serviceAccountJson) {
    try {
      const parsed = JSON.parse(env.google.serviceAccountJson) as { client_email?: string };
      return parsed.client_email ?? "";
    } catch {
      return "";
    }
  }
  return "";
}

export const formConfigController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await formConfigService.list({ user: req.user }));
  }),

  serviceAccount: asyncHandler(async (_req: Request, res: Response) => {
    ok(res, { email: resolveServiceAccountEmail() });
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const input = req.body as CreateFormConfigInput;
    created(res, await formConfigService.create(input));
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    await formConfigService.remove(req.params.id as string);
    ok(res, { deleted: true });
  }),

  updateMembers: asyncHandler(async (req: Request, res: Response) => {
    const { memberIds } = req.body as { memberIds: string[] };
    ok(res, await formConfigService.updateMembers(req.params.id as string, memberIds));
  }),

  responses: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await formResponsesService.getResponses(req.params.id as string, req.user));
  }),

  createEntry: asyncHandler(async (req: Request, res: Response) => {
    const { data } = req.body as FormEntryInput;
    created(res, await formEntriesService.create(req.params.id as string, data, req.user!));
  }),

  updateEntry: asyncHandler(async (req: Request, res: Response) => {
    const { data } = req.body as FormEntryInput;
    ok(res, await formEntriesService.update(req.params.id as string, req.params.row as string, data, req.user!));
  }),

  removeEntry: asyncHandler(async (req: Request, res: Response) => {
    await formEntriesService.remove(req.params.id as string, req.params.row as string, req.user!);
    ok(res, { deleted: true });
  }),

  statuses: asyncHandler(async (req: Request, res: Response) => {
    ok(res, await formResponseStatusService.listForForm(req.params.id as string));
  }),

  setStatus: asyncHandler(async (req: Request, res: Response) => {
    const { status } = req.body as SetFormResponseStatusInput;
    const row = Number(req.params.row);
    const saved = await formResponseStatusService.setStatus(req.params.id as string, row, status);
    ok(res, saved);
  }),
};
