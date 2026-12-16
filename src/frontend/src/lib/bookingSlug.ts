/**
 * The salon's public address (RSV-02 criterio 2): 3–40 characters of lower-case letters, digits and
 * hyphens (never at the ends, never doubled). The server decides the rest (reserved words, who
 * already has it); this only saves a round trip for what is obviously wrong.
 */
export const SLUG_MIN = 3;
export const SLUG_MAX = 40;
const FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type SlugProblem = "LENGTH" | "FORMAT" | null;

/** What is wrong with `raw` as an address, or null when it looks fine. */
export function slugProblem(raw: string): SlugProblem {
  const s = raw.trim().toLowerCase();
  if (s.length < SLUG_MIN || s.length > SLUG_MAX) return "LENGTH";
  return FORMAT.test(s) ? null : "FORMAT";
}
