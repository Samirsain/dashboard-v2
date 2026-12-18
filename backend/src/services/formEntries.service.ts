import { sheetsConfig } from "../config/sheets.config";
import { dataService, type SheetRecord } from "./data.service";
import { formConfigService } from "./formConfig.service";
import { formatTimestamp } from "../utils/date";
import { AppError } from "../utils/AppError";
import type { FormConfig, FormResponses, JwtClaims } from "../types";

const entity = sheetsConfig.formEntries;
const TIMESTAMP = "Timestamp";

function parseData(raw: string): Record<string, string> {
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

function toRow(record: SheetRecord): FormResponses["rows"][number] {
  return {
    row: Number(record["Row Number"]),
    data: { ...parseData(record["Data"] ?? ""), [TIMESTAMP]: record["CreatedAt"] ?? "" },
  };
}

/** Keeps only the form's own fields, and insists on the required ones. */
function cleanData(form: FormConfig, input: Record<string, string>): string {
  const data: Record<string, string> = {};
  for (const { label, required } of form.fields) {
    const value = (input[label] ?? "").trim();
    if (required && !value) throw AppError.badRequest(`${label} is required.`);
    data[label] = value;
  }
  return JSON.stringify(data);
}

/** The form, if this user may see it and its entries are kept in the dashboard. */
async function getForm(formId: string, user?: JwtClaims): Promise<FormConfig> {
  const form = await formConfigService.findById(formId);
  if (!form) throw AppError.notFound(`Form "${formId}" not found.`);
  if (!formConfigService.canAccess(form, user)) throw AppError.forbidden("You don't have access to this form.");
  if (form.fields.length === 0) throw AppError.badRequest("This form's responses come from Google Sheets.");
  return form;
}

async function assertEntryOf(formId: string, row: string): Promise<void> {
  const record = await dataService.findById(entity, row);
  if (record?.["Form ID"] !== formId) throw AppError.notFound("Entry not found.");
}

/** Entries of forms kept in our own database rather than in a Google Sheet. */
export const formEntriesService = {
  /** Newest first, so an entry just added is on the first page. */
  async list(form: FormConfig): Promise<FormResponses> {
    const records = await dataService.findWhere(entity, "Form ID", form.id);
    return {
      headers: [TIMESTAMP, ...form.fields.map((f) => f.label)],
      rows: records.map(toRow).sort((a, b) => b.row - a.row),
    };
  },

  async create(formId: string, input: Record<string, string>, user: JwtClaims) {
    const form = await getForm(formId, user);
    const saved = await dataService.append(entity, {
      "Form ID": formId,
      Data: cleanData(form, input),
      CreatedAt: formatTimestamp(),
      CreatedBy: user.sub,
    });
    return toRow(saved);
  },

  async update(formId: string, row: string, input: Record<string, string>, user: JwtClaims) {
    const form = await getForm(formId, user);
    await assertEntryOf(formId, row);
    return toRow(await dataService.updateById(entity, row, { Data: cleanData(form, input) }));
  },

  async remove(formId: string, row: string, user: JwtClaims): Promise<void> {
    await getForm(formId, user);
    await assertEntryOf(formId, row);
    await dataService.deleteById(entity, row);
  },
};
