import { getSupabase } from "../config/supabase";
import type { SheetEntityConfig } from "../config/sheets.config";
import { AppError } from "../utils/AppError";
import { logger } from "../utils/logger";

/** A record keyed by human-readable headers (e.g. "Doer ID"), values as strings. */
export type SheetRecord = Record<string, string>;

/**
 * Primary data-access layer, backed by Supabase (Postgres).
 *
 * It exposes exactly the same surface the codebase used against Google Sheets
 * — findAll / findById / append / updateById / deleteById — and works in the
 * same header-keyed record shape, so domain services (tasks, users, ...) only
 * had to swap which object they call. All Postgres columns are `text`, mirroring
 * the string-only model the app already used, so nothing about the domain
 * mapping (toTask, toUser, ...) had to change.
 *
 * Google Sheets is no longer the source of truth; it's written to only by the
 * daily backup job.
 */

/** Header-keyed record -> snake_case DB row, using the entity's column map. */
function recordToRow(entity: SheetEntityConfig, record: Partial<SheetRecord>): Record<string, string> {
  const row: Record<string, string> = {};
  for (const [header, column] of Object.entries(entity.columns)) {
    if (record[header] !== undefined) row[column] = record[header] as string;
  }
  return row;
}

/** DB row -> header-keyed record, using the entity's column map. */
function rowToRecord(entity: SheetEntityConfig, row: Record<string, unknown>): SheetRecord {
  const record: SheetRecord = {};
  for (const [header, column] of Object.entries(entity.columns)) {
    const value = row[column];
    record[header] = value === null || value === undefined ? "" : String(value);
  }
  return record;
}

/** The Postgres column backing the entity's ID header. */
function idColumnName(entity: SheetEntityConfig): string {
  const column = entity.columns[entity.idColumn];
  if (!column) {
    throw new AppError(
      `Misconfigured entity "${entity.table}": idColumn "${entity.idColumn}" has no column mapping.`,
      500,
      "CONFIG_ERROR"
    );
  }
  return column;
}

/** The Postgres column backing an arbitrary record header. */
function columnFor(entity: SheetEntityConfig, header: string): string {
  const column = entity.columns[header];
  if (!column) {
    throw new AppError(
      `Misconfigured entity "${entity.table}": header "${header}" has no column mapping.`,
      500,
      "CONFIG_ERROR"
    );
  }
  return column;
}

function fail(operation: string, error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "Unknown error";
  logger.error({ operation, code: error?.code, message }, "Supabase query failed");
  throw new AppError(`Database error during ${operation}: ${message}`, 502, "DB_ERROR");
}

/**
 * Every row of a table (optionally where `column` is one of `values`).
 *
 * PostgREST returns at most "Max rows" per request (1000 by default on
 * Supabase) and silently drops the rest — no error, just a short list. So the
 * first request also asks for the total. If that one page held everything —
 * the usual case, and the same query as before — that's the answer. If not,
 * the full set is read page by page, ordered by the id column so pages
 * neither overlap nor skip rows.
 */
async function selectAll(
  entity: SheetEntityConfig,
  operation: string,
  where?: { column: string; values: string[] }
): Promise<SheetRecord[]> {
  const query = (count: boolean) => {
    let q = getSupabase()
      .from(entity.table)
      .select("*", count ? { count: "exact" } : undefined);
    if (where) {
      q = where.values.length === 1 ? q.eq(where.column, where.values[0]!) : q.in(where.column, where.values);
    }
    return q;
  };
  const toRecords = (rows: unknown[] | null) =>
    (rows ?? []).map((row) => rowToRecord(entity, row as Record<string, unknown>));

  const first = await query(true);
  if (first.error) fail(operation, first.error);
  const pageSize = first.data?.length ?? 0;
  const total = first.count ?? pageSize;
  if (pageSize === 0 || total <= pageSize) return toRecords(first.data);

  const idColumn = idColumnName(entity);
  const offsets: number[] = [];
  for (let offset = 0; offset < total; offset += pageSize) offsets.push(offset);
  const pages = await Promise.all(
    offsets.map(async (offset) => {
      const { data, error } = await query(false).order(idColumn).range(offset, offset + pageSize - 1);
      if (error) fail(operation, error);
      return toRecords(data);
    })
  );
  return pages.flat();
}

export const dataService = {
  async findAll(entity: SheetEntityConfig): Promise<SheetRecord[]> {
    return selectAll(entity, `findAll(${entity.table})`);
  },

  async findById(entity: SheetEntityConfig, id: string): Promise<SheetRecord | null> {
    const { data, error } = await getSupabase()
      .from(entity.table)
      .select("*")
      .eq(idColumnName(entity), id)
      .maybeSingle();
    if (error) fail(`findById(${entity.table})`, error);
    return data ? rowToRecord(entity, data as Record<string, unknown>) : null;
  },

  /**
   * Every row where `header` (a record header, e.g. "Template ID") equals
   * `value`. The same filtering done in JS after a findAll costs a full table
   * read every call, which is fine at a few hundred rows and not fine at a few
   * hundred thousand — this pushes it down to Postgres instead.
   */
  async findWhere(entity: SheetEntityConfig, header: string, value: string): Promise<SheetRecord[]> {
    return selectAll(entity, `findWhere(${entity.table}, ${header})`, {
      column: columnFor(entity, header),
      values: [value],
    });
  },

  /**
   * Every row whose `header` is any of `values` — the batched form of
   * findWhere, for "all the events belonging to these runs".
   *
   * PostgREST puts the `in` list in the query string, so a few thousand ids
   * would blow past URL limits; the list is chunked and the chunks issued
   * together rather than left to fail at some unpredictable size.
   */
  async findWhereIn(entity: SheetEntityConfig, header: string, values: string[]): Promise<SheetRecord[]> {
    if (values.length === 0) return [];
    const column = columnFor(entity, header);
    const unique = Array.from(new Set(values));
    const CHUNK = 200;

    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += CHUNK) chunks.push(unique.slice(i, i + CHUNK));

    const results = await Promise.all(
      chunks.map((chunk) =>
        selectAll(entity, `findWhereIn(${entity.table}, ${header})`, { column, values: chunk })
      )
    );
    return results.flat();
  },

  async append(entity: SheetEntityConfig, record: SheetRecord): Promise<SheetRecord> {
    const row = recordToRow(entity, record);
    const { data, error } = await getSupabase()
      .from(entity.table)
      .insert(row)
      .select("*")
      .single();
    if (error) fail(`append(${entity.table})`, error);
    return rowToRecord(entity, data as Record<string, unknown>);
  },

  async updateById(
    entity: SheetEntityConfig,
    id: string,
    updates: Partial<SheetRecord>
  ): Promise<SheetRecord> {
    const patch = recordToRow(entity, updates);
    const { data, error } = await getSupabase()
      .from(entity.table)
      .update(patch)
      .eq(idColumnName(entity), id)
      .select("*")
      .maybeSingle();
    if (error) fail(`updateById(${entity.table})`, error);
    if (!data) {
      throw AppError.notFound(`No record with ${entity.idColumn} "${id}" in "${entity.table}".`);
    }
    return rowToRecord(entity, data as Record<string, unknown>);
  },

  async deleteById(entity: SheetEntityConfig, id: string): Promise<void> {
    const { data, error } = await getSupabase()
      .from(entity.table)
      .delete()
      .eq(idColumnName(entity), id)
      .select(idColumnName(entity));
    if (error) fail(`deleteById(${entity.table})`, error);
    if (!data || data.length === 0) {
      throw AppError.notFound(`No record with ${entity.idColumn} "${id}" in "${entity.table}".`);
    }
  },

  /** Deletes every row in the entity's table. Irreversible — used only for explicit admin "clear all" actions. */
  async deleteAll(entity: SheetEntityConfig): Promise<number> {
    const { data, error } = await getSupabase()
      .from(entity.table)
      .delete()
      .not(idColumnName(entity), "is", null)
      .select(idColumnName(entity));
    if (error) fail(`deleteAll(${entity.table})`, error);
    return data?.length ?? 0;
  },

  /** Deletes every row where `header` (a record header, e.g. "Status") equals `value`. Irreversible. */
  async deleteWhere(entity: SheetEntityConfig, header: string, value: string): Promise<number> {
    const column = columnFor(entity, header);
    const { data, error } = await getSupabase()
      .from(entity.table)
      .delete()
      .eq(column, value)
      .select(idColumnName(entity));
    if (error) fail(`deleteWhere(${entity.table}, ${header}=${value})`, error);
    return data?.length ?? 0;
  },
};
