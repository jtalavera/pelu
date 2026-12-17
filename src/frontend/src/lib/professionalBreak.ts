/** HU-79: the daily break (lunch…) of a professional, as the API sends it. */
export type DailyBreak = {
  startTime: string;
  endTime: string;
  label: string | null;
  /** Weekdays it repeats on: 1 = Monday … 7 = Sunday. */
  days: number[];
};

/** «12:00:00» / «12:00» → minutes since midnight. */
export function toMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** The break when it applies on that weekday (1 = Monday … 7 = Sunday), otherwise null. */
export function breakOnDay(b: DailyBreak | null | undefined, dayOfWeek: number): DailyBreak | null {
  return b && b.days.includes(dayOfWeek) ? b : null;
}

/** Whether [start, start + duration) touches the break of that weekday. */
export function overlapsBreak(
  b: DailyBreak | null | undefined,
  dayOfWeek: number,
  startHHMM: string,
  durationMinutes: number,
): boolean {
  const active = breakOnDay(b, dayOfWeek);
  if (!active) return false;
  const start = toMinutes(startHHMM);
  const end = start + durationMinutes;
  return start < toMinutes(active.endTime) && end > toMinutes(active.startTime);
}

/** JS Date.getDay() (0 = Sunday) → 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: Date): number {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}
