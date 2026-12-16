import type { CalendarBlock } from "../api/timeOff";

/**
 * RSV-01 (A1b): what the agenda does with the absences and closures the server sends. A closure
 * affects every professional; an absence only its own. A block's end is exclusive.
 */

const startMs = (b: CalendarBlock) => new Date(b.startAt).getTime();
const endMs = (b: CalendarBlock) => new Date(b.endAt).getTime();

/** Whether the block shares time with `[from, to)` (epoch ms). */
export function overlaps(b: CalendarBlock, from: number, to: number): boolean {
  return startMs(b) < to && endMs(b) > from;
}

/** Whether the block gets in the way of this professional (a closure always does). */
export function appliesToProfessional(b: CalendarBlock, professionalId: number | null | undefined): boolean {
  return b.kind === "CLOSURE" || (professionalId != null && b.professionalId === professionalId);
}

/** The blocks of `[from, to)`, closures first and then by start. */
export function blocksInRange(blocks: CalendarBlock[], from: number, to: number): CalendarBlock[] {
  return blocks
    .filter((b) => overlaps(b, from, to))
    .sort((a, b) => (a.kind === b.kind ? startMs(a) - startMs(b) : a.kind === "CLOSURE" ? -1 : 1));
}

/**
 * The first block a turno of `professionalId` during `[from, to)` would fall on, or null. Used to
 * ask «¿Agendar igual?» before saving (RSV-01 criterio 5): the server never refuses staff.
 */
export function findBlockConflict(
  blocks: CalendarBlock[],
  professionalId: number,
  from: number,
  to: number,
): CalendarBlock | null {
  return (
    blocksInRange(blocks, from, to).find((b) => appliesToProfessional(b, professionalId)) ?? null
  );
}

/**
 * Where a block is shaded inside the column of `day` (local midnight): `top` and `height` in
 * pixels, clipped to the hours the grid shows (`gridStart`..`gridEnd`, in hours), or null when it
 * does not reach the visible part of that day.
 */
export function blockSegmentPx(
  b: CalendarBlock,
  day: Date,
  gridStart: number,
  gridEnd: number,
  pxPerHour: number,
): { top: number; height: number } | null {
  const dayStart = new Date(day);
  dayStart.setHours(0, 0, 0, 0);
  const visibleFrom = dayStart.getTime() + gridStart * 3_600_000;
  const visibleTo = dayStart.getTime() + gridEnd * 3_600_000;
  const from = Math.max(startMs(b), visibleFrom);
  const to = Math.min(endMs(b), visibleTo);
  if (to <= from) return null;
  return {
    top: ((from - visibleFrom) / 3_600_000) * pxPerHour,
    height: ((to - from) / 3_600_000) * pxPerHour,
  };
}
