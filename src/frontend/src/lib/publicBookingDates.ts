/** Date helpers of the public booking page. Dates are the salon's local `yyyy-MM-dd` (RT-06). */

/** `yyyy-MM-dd` shifted by `days` (calendar arithmetic, no time zone involved). */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days, 12)).toISOString().slice(0, 10);
}

/** The smaller of two `yyyy-MM-dd` dates. */
export function minYmd(a: string, b: string): string {
  return a <= b ? a : b;
}

/** «lun., 7 dic.» in the page language. The date is written as a calendar day, never converted. */
export function formatDayLabel(ymd: string, language: string, style: "short" | "long" = "short"): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ""; // not a calendar day: show nothing rather than break the page
  return new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    weekday: style === "long" ? "long" : "short",
    day: "numeric",
    month: style === "long" ? "long" : "short",
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}
