import { describe, expect, it } from "vitest";
import { allDayRange, toLocalInput, toLocalYmd } from "./timeOffFormat";

describe("timeOffFormat", () => {
  it("formats a local date as yyyy-MM-dd and as a datetime-local value", () => {
    const d = new Date(2026, 10, 7, 9, 5);
    expect(toLocalYmd(d)).toBe("2026-11-07");
    expect(toLocalInput(d)).toBe("2026-11-07T09:05");
  });

  it("the last day of an all-day block is the day before its exclusive end", () => {
    const start = new Date(2026, 10, 2, 0, 0).toISOString();
    const end = new Date(2026, 10, 5, 0, 0).toISOString(); // exclusive: the 5th at 00:00
    expect(allDayRange(start, end)).toEqual({ first: "2026-11-02", last: "2026-11-04" });
  });

  it("a single all-day block starts and ends on the same day", () => {
    const start = new Date(2026, 10, 2, 0, 0).toISOString();
    const end = new Date(2026, 10, 3, 0, 0).toISOString();
    expect(allDayRange(start, end)).toEqual({ first: "2026-11-02", last: "2026-11-02" });
  });
});
