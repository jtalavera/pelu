import { describe, expect, it } from "vitest";
import { addDaysYmd, formatDayLabel, minYmd } from "./publicBookingDates";

describe("publicBookingDates", () => {
  it("adds days across month and year ends", () => {
    expect(addDaysYmd("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysYmd("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("picks the smaller date", () => {
    expect(minYmd("2026-12-01", "2026-12-14")).toBe("2026-12-01");
    expect(minYmd("2026-12-20", "2026-12-14")).toBe("2026-12-14");
  });

  it("shows nothing for a value that is not a calendar day", () => {
    expect(formatDayLabel("", "es")).toBe("");
    expect(formatDayLabel("ayer", "en", "long")).toBe("");
  });

  it("writes the calendar day without shifting it by the visitor's time zone", () => {
    expect(formatDayLabel("2026-12-07", "en")).toContain("7");
    expect(formatDayLabel("2026-12-07", "en", "long")).toContain("Monday");
    expect(formatDayLabel("2026-12-07", "es", "long")).toContain("lunes");
  });
});
