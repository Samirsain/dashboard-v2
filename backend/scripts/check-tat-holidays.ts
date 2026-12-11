/// <reference types="node" />
/**
 * Self-check: workflow deadlines skip holidays the same way they skip Sundays.
 * Run: npx tsx scripts/check-tat-holidays.ts   (no DB needed)
 */
import assert from "node:assert/strict";
import { addTAT, setHolidays } from "../src/utils/tatEngine";

// Saturday 2026-12-12, 17:30 IST (12:00Z). One working hour is left that day.
const satEvening = new Date("2026-12-12T12:00:00Z");

setHolidays([]);
// 1h Saturday + Sunday off + 1h Monday -> Monday 10:30 IST.
assert.equal(addTAT(satEvening, "2h")?.toISOString(), "2026-12-14T05:00:00.000Z");

setHolidays(["2026-12-14"]); // Monday is a holiday
// ... now Monday is skipped too -> Tuesday 10:30 IST.
assert.equal(addTAT(satEvening, "2h")?.toISOString(), "2026-12-15T05:00:00.000Z");
// NEXT_DAY from Saturday -> end of Tuesday (18:30 IST = 13:00Z).
assert.equal(addTAT(satEvening, "NEXT_DAY")?.toISOString(), "2026-12-15T13:00:00.000Z");
// A step that starts on the holiday itself waits for Tuesday morning.
assert.equal(addTAT(new Date("2026-12-14T06:00:00Z"), "30m")?.toISOString(), "2026-12-15T04:30:00.000Z");

console.log("tat holiday checks passed");
