import { describe, expect, it } from "vitest";
import type { CalendarBlock } from "../api/timeOff";
import { appliesToProfessional, blockSegmentPx, blocksInRange, findBlockConflict, overlaps } from "./calendarBlocks";

const at = (h: number, m = 0, d = 10) => new Date(2026, 11, d, h, m).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const timeOff = (id: number, professionalId: number, from: number, to: number): CalendarBlock => ({
  kind: "TIME_OFF",
  id,
  professionalId,
  startAt: iso(from),
  endAt: iso(to),
  allDay: false,
  reason: "VACATION",
});
const closure = (id: number, from: number, to: number): CalendarBlock => ({
  kind: "CLOSURE",
  id,
  startAt: iso(from),
  endAt: iso(to),
  allDay: false,
  reason: "OTHER",
});

describe("calendarBlocks", () => {
  it("overlap is half-open: a block that ends where the turno starts does not overlap", () => {
    const b = timeOff(1, 7, at(9), at(10));
    expect(overlaps(b, at(10), at(11))).toBe(false);
    expect(overlaps(b, at(9, 30), at(10, 30))).toBe(true);
    expect(overlaps(b, at(8), at(9))).toBe(false);
  });

  it("a closure applies to every professional, an absence only to its own", () => {
    expect(appliesToProfessional(closure(1, at(9), at(10)), 7)).toBe(true);
    expect(appliesToProfessional(timeOff(2, 7, at(9), at(10)), 7)).toBe(true);
    expect(appliesToProfessional(timeOff(2, 7, at(9), at(10)), 8)).toBe(false);
    expect(appliesToProfessional(timeOff(2, 7, at(9), at(10)), null)).toBe(false);
  });

  it("finds the block a turno would fall on, ignoring other professionals' absences", () => {
    const blocks = [timeOff(1, 8, at(9), at(12)), timeOff(2, 7, at(10), at(11))];
    expect(findBlockConflict(blocks, 7, at(10, 30), at(11, 30))?.id).toBe(2);
    expect(findBlockConflict(blocks, 7, at(11), at(12))).toBeNull();
    expect(findBlockConflict(blocks, 9, at(10), at(11))).toBeNull();
  });

  it("a closure is found for any professional, and listed before absences", () => {
    const blocks = [timeOff(1, 7, at(9), at(12)), closure(5, at(8), at(18))];
    expect(findBlockConflict(blocks, 99, at(10), at(11))?.id).toBe(5);
    expect(blocksInRange(blocks, at(0), at(23)).map((b) => b.kind)).toEqual(["CLOSURE", "TIME_OFF"]);
  });

  it("shades only the visible part of a block, in pixels", () => {
    const day = new Date(2026, 11, 10);
    // Grid shows 8:00–18:00 at 64 px/hour; a block 10:00–12:30 starts 2 h in and is 2.5 h tall.
    expect(blockSegmentPx(timeOff(1, 7, at(10), at(12, 30)), day, 8, 18, 64)).toEqual({ top: 128, height: 160 });
    // Clipped at the top and at the bottom of the grid.
    expect(blockSegmentPx(timeOff(1, 7, at(6), at(9)), day, 8, 18, 64)).toEqual({ top: 0, height: 64 });
    expect(blockSegmentPx(timeOff(1, 7, at(17), at(20)), day, 8, 18, 64)).toEqual({ top: 576, height: 64 });
  });

  it("does not shade a block of another day or outside the visible hours", () => {
    const day = new Date(2026, 11, 10);
    expect(blockSegmentPx(timeOff(1, 7, at(10, 0, 11), at(12, 0, 11)), day, 8, 18, 64)).toBeNull();
    expect(blockSegmentPx(timeOff(1, 7, at(19), at(22)), day, 8, 18, 64)).toBeNull();
  });

  it("a block that spans several days covers each day column fully", () => {
    const b = timeOff(1, 7, at(0, 0, 9), at(0, 0, 13));
    expect(blockSegmentPx(b, new Date(2026, 11, 10), 8, 18, 64)).toEqual({ top: 0, height: 640 });
  });
});
