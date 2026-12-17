import { describe, expect, it } from "vitest";
import { breakOnDay, isoWeekday, overlapsBreak, toMinutes, type DailyBreak } from "./professionalBreak";

const lunch: DailyBreak = { startTime: "12:00:00", endTime: "13:00:00", label: "Almuerzo", days: [1, 2, 3, 4, 5] };

describe("professionalBreak", () => {
  it("parses API times", () => {
    expect(toMinutes("12:30:00")).toBe(750);
    expect(toMinutes("09:05")).toBe(545);
  });

  it("applies only on its weekdays", () => {
    expect(breakOnDay(lunch, 1)).toBe(lunch);
    expect(breakOnDay(lunch, 6)).toBeNull();
    expect(breakOnDay(null, 1)).toBeNull();
  });

  it("detects overlaps but not touching edges", () => {
    expect(overlapsBreak(lunch, 1, "12:30", 30)).toBe(true);
    expect(overlapsBreak(lunch, 1, "11:30", 60)).toBe(true); // crosses the start
    expect(overlapsBreak(lunch, 1, "11:30", 30)).toBe(false); // ends when it starts
    expect(overlapsBreak(lunch, 1, "13:00", 30)).toBe(false); // starts when it ends
    expect(overlapsBreak(lunch, 6, "12:30", 30)).toBe(false); // Saturday: no break
  });

  it("maps JS weekdays to Monday-first", () => {
    expect(isoWeekday(new Date("2026-12-20T12:00:00"))).toBe(7); // Sunday
    expect(isoWeekday(new Date("2026-12-21T12:00:00"))).toBe(1); // Monday
  });
});
