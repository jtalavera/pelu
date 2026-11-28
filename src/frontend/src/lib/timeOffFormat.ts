/** Local-date helpers for absences and closures (RSV-01). The server stores instants. */

/** `yyyy-MM-dd` of a local date. */
export function toLocalYmd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** `yyyy-MM-ddTHH:mm` (the value of a datetime-local input) of a local date. */
export function toLocalInput(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${toLocalYmd(d)}T${hh}:${mm}`;
}

/**
 * The first and LAST local day of an all-day block. The block's end is exclusive (it ends at the
 * next midnight), so its last day is the day before that.
 */
export function allDayRange(startIso: string, endIso: string): { first: string; last: string } {
  const start = new Date(startIso);
  const lastMoment = new Date(new Date(endIso).getTime() - 1);
  return { first: toLocalYmd(start), last: toLocalYmd(lastMoment) };
}
