import { env } from "../config/env";

/**
 * The Deadline Cascade engine (WFMS PRD §6-7, Model A):
 *   Planned(step_n) = addTAT(Actual(step_{n-1}), TAT(step_n))
 * Each step's own TAT governs its own window, measured business-hours-only
 * from the moment it becomes active. Calendar: 09:30-18:30, Sunday off, plus
 * whatever dates are in the holidays table (see setHolidays).
 */

const WORK_START = { hour: 9, minute: 30 };
const WORK_END = { hour: 18, minute: 30 };
const TIMEZONE = env.scheduler.timezone;

/** "WHENEVER_NEEDED" steps have no hard deadline. */
export const WHENEVER_NEEDED = "WHENEVER_NEEDED";
export const SAME_DAY = "SAME_DAY";
export const NEXT_DAY = "NEXT_DAY";

function partsInTz(date: Date) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = formatter.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: get("weekday"), // "Sun", "Mon", ...
  };
}

/** Builds a UTC Date for a given Y/M/D + H:M *in the configured timezone*. */
function zonedDate(year: number, month: number, day: number, hour: number, minute: number): Date {
  // Construct as if UTC, then correct by the timezone's offset at that instant.
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const probe = new Date(naiveUtc);
  const tzParts = partsInTz(probe);
  const asUtcOfTzParts = Date.UTC(tzParts.year, tzParts.month - 1, tzParts.day, tzParts.hour, tzParts.minute, 0);
  const offsetMs = naiveUtc - asUtcOfTzParts;
  return new Date(naiveUtc + offsetMs);
}

/** YYYY-MM-DD dates that are off, kept in sync by holidaysService. */
let holidays = new Set<string>();

export function setHolidays(dates: Iterable<string>): void {
  holidays = new Set(dates);
}

/** Sunday or a company holiday — no business hours that day. */
function isOffDay(date: Date): boolean {
  const p = partsInTz(date);
  if (p.weekday === "Sun") return true;
  const iso = `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  return holidays.has(iso);
}

function startOfWorkDay(date: Date): Date {
  const p = partsInTz(date);
  return zonedDate(p.year, p.month, p.day, WORK_START.hour, WORK_START.minute);
}

function endOfWorkDay(date: Date): Date {
  const p = partsInTz(date);
  return zonedDate(p.year, p.month, p.day, WORK_END.hour, WORK_END.minute);
}

function addCalendarDay(date: Date): Date {
  const p = partsInTz(date);
  // Noon avoids DST edge cases when just stepping the calendar day forward.
  const noon = zonedDate(p.year, p.month, p.day, 12, 0);
  return new Date(noon.getTime() + 24 * 3600 * 1000);
}

/** Rolls forward to the next working day (skipping Sundays and holidays), returning its start-of-day. */
function nextWorkingDayStart(date: Date): Date {
  let d = addCalendarDay(date);
  while (isOffDay(d)) d = addCalendarDay(d);
  return startOfWorkDay(d);
}

/** Snaps a moment forward to the next point that's inside working hours on a working day. */
function nextWorkingMoment(date: Date): Date {
  if (isOffDay(date)) return nextWorkingDayStart(date);
  const dayStart = startOfWorkDay(date);
  const dayEnd = endOfWorkDay(date);
  if (date < dayStart) return dayStart;
  if (date >= dayEnd) return nextWorkingDayStart(date);
  return date;
}

/**
 * Adds `hours` of business time to `start`, skipping non-working hours,
 * Sundays and holidays, rolling the remainder across day boundaries.
 */
export function addBusinessHours(start: Date, hours: number): Date {
  return addBusinessMinutes(start, hours * 60);
}

/**
 * Adds `minutes` of business time to `start`, skipping non-working hours,
 * Sundays and holidays, rolling the remainder across day boundaries. Short steps ("15m")
 * are common, so minutes — not hours — is the underlying unit.
 */
export function addBusinessMinutes(start: Date, minutes: number): Date {
  let remainingMs = minutes * 60 * 1000;
  let current = nextWorkingMoment(start);

  while (remainingMs > 0) {
    const dayEnd = endOfWorkDay(current);
    const availableMs = dayEnd.getTime() - current.getTime();
    if (remainingMs <= availableMs) {
      return new Date(current.getTime() + remainingMs);
    }
    remainingMs -= availableMs;
    current = nextWorkingDayStart(current);
  }
  return current;
}

/**
 * Canonical TAT string forms (PRD §7.1):
 *   "<number>m"      duration in business minutes (e.g. "30m")
 *   "<number>h"      duration in business hours (bare numbers also accepted -> hours)
 *   "SAME_DAY"       end of the current working day (18:30)
 *   "NEXT_DAY"       end of the next working day (18:30)
 *   "WHENEVER_NEEDED" no hard deadline -> returns null
 */
export function addTAT(start: Date, tat: string): Date | null {
  const normalized = tat.trim().toUpperCase();

  if (normalized === WHENEVER_NEEDED) return null;

  if (normalized === SAME_DAY) {
    const moment = nextWorkingMoment(start);
    return endOfWorkDay(moment);
  }

  if (normalized === NEXT_DAY) {
    const moment = nextWorkingMoment(start);
    return endOfWorkDay(nextWorkingDayStart(moment));
  }

  const minutesMatch = tat.trim().match(/^(\d+(?:\.\d+)?)\s*m$/i);
  if (minutesMatch) {
    return addBusinessMinutes(start, Number(minutesMatch[1]));
  }

  // Bare numbers stay hours, so existing "4" values keep their meaning.
  const hoursMatch = tat.trim().match(/^(\d+(?:\.\d+)?)\s*h?$/i);
  if (hoursMatch) {
    return addBusinessHours(start, Number(hoursMatch[1]));
  }

  throw new Error(`Unrecognized TAT value: "${tat}"`);
}

/**
 * A "Whenever Needed" step still needs a target so the doer isn't left with
 * no idea when it's due. Rather than a duration, MD/PC picks an actual
 * calendar date when starting the run — stored on that step's event as
 * "WHENEVER_NEEDED:2026-08-15" — and this resolves it to 18:30 IST on that
 * exact date. Unlike TAT durations, a manually chosen date is NOT rolled
 * forward off a Sunday: it's the date the person picked, not a computed one.
 */
export function deadlineAt(dateStr: string): Date {
  // Anchoring at noon UTC keeps the date inside the same IST calendar day
  // regardless of DST-free India's fixed +5:30 offset.
  const anchor = new Date(`${dateStr}T12:00:00.000Z`);
  return endOfWorkDay(anchor);
}

/** Business-hours delay between actual and planned completion, in minutes. Positive = late. */
export function delayMinutes(planned: Date | null, actual: Date | null): number | null {
  if (!planned || !actual) return null;
  return Math.round((actual.getTime() - planned.getTime()) / 60000);
}
