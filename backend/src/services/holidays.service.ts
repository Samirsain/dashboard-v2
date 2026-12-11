import { sheetsConfig } from "../config/sheets.config";
import { dataService } from "./data.service";
import { setHolidays } from "../utils/tatEngine";
import { AppError } from "../utils/AppError";
import type { Holiday } from "../types";

const entity = sheetsConfig.holidays;

/**
 * Holiday dates, cached in memory. The TAT engine is synchronous and asks
 * "is this day off?" many times per deadline, so it reads this cache rather
 * than the DB. Every add/remove made through the API refreshes it; an edit
 * made straight in the database shows up after the next restart.
 */
let loaded: Promise<Holiday[]> | null = null;

function load(): Promise<Holiday[]> {
  loaded = dataService
    .findAll(entity)
    .then((records) => {
      const list = records
        .map((r) => ({ date: r["Date"] ?? "", name: r["Name"] ?? "" }))
        .sort((a, b) => a.date.localeCompare(b.date));
      setHolidays(list.map((h) => h.date));
      return list;
    })
    .catch((err) => {
      loaded = null; // a failed load must be retried, not cached
      throw err;
    });
  return loaded;
}

export const holidaysService = {
  list(): Promise<Holiday[]> {
    return loaded ?? load();
  },

  /** Make sure the TAT engine knows the holidays before it computes a deadline. */
  async ensureLoaded(): Promise<void> {
    await this.list();
  },

  async isHoliday(date: string): Promise<boolean> {
    return (await this.list()).some((h) => h.date === date);
  },

  async add(date: string, name: string): Promise<Holiday> {
    if (await this.isHoliday(date)) throw AppError.conflict(`${date} is already a holiday.`);
    await dataService.append(entity, { Date: date, Name: name, CreatedAt: new Date().toISOString() });
    await load();
    return { date, name };
  },

  async remove(date: string): Promise<void> {
    await dataService.deleteById(entity, date);
    await load();
  },
};
