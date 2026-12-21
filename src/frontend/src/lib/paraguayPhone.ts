/**
 * Paraguay phone number formatting helpers.
 *
 * Local layout: `(0XXX) XXX-XXX` — area code wrapped in parentheses, then a
 * 6-digit subscriber number split with a hyphen at the midpoint.
 *
 * The mask is *progressive*: as the user types digits the format is built
 * incrementally so partial input still reads naturally:
 *   "0"          -> "0"
 *   "098"        -> "(098"
 *   "0981"       -> "(0981)"
 *   "0981123"    -> "(0981) 123"
 *   "0981123456" -> "(0981) 123-456"
 *
 * If the leading "0" is omitted while typing (e.g. user types "981123456"),
 * the formatter assumes the area code starts with the next digit and does NOT
 * inject the leading 0; it just groups what was entered.
 *
 * The formatter never mutates non-digits in cosmetic ways: it strips
 * everything that is not a digit and reapplies the mask.
 */

const SUBSCRIBER_LENGTH = 6;
const AREA_CODE_LENGTH = 4;
const TOTAL_LOCAL_DIGITS = AREA_CODE_LENGTH + SUBSCRIBER_LENGTH; // 10

/** Returns only digit characters from the string. */
export function digitsOnly(raw: string): string {
  return (raw ?? "").replace(/\D+/g, "");
}

/**
 * Formats a Paraguay landline / mobile number using the canonical local
 * pattern `(0XXX) XXX-XXX`. Caps input to 10 digits.
 */
export function formatParaguayPhone(raw: string): string {
  const d = digitsOnly(raw).slice(0, TOTAL_LOCAL_DIGITS);
  if (d.length === 0) return "";
  if (d.length <= AREA_CODE_LENGTH) {
    return `(${d}`;
  }
  const area = d.slice(0, AREA_CODE_LENGTH);
  const rest = d.slice(AREA_CODE_LENGTH);
  if (rest.length <= 3) {
    return `(${area}) ${rest}`;
  }
  const first = rest.slice(0, 3);
  const second = rest.slice(3, 6);
  return `(${area}) ${first}-${second}`;
}

/**
 * `true` when the input has the full local number (4-digit area code + 6-digit
 * subscriber). Other shapes are accepted in the form (international numbers,
 * partial numbers) but this helper recognizes a complete national number.
 */
export function isCompleteParaguayPhone(raw: string): boolean {
  return digitsOnly(raw).length === TOTAL_LOCAL_DIGITS;
}

const COUNTRY_CODE = "595";

/**
 * A stored number written the way the form edits it: `(0981) 123-456`. The online booking used to
 * leave the client's phone in the international shape (`+595981123456`), which the form rejects
 * ("10 digits expected"), so those are converted when the ficha opens. Any other value comes back
 * unchanged (trimmed), and empty/null comes back as "".
 */
export function toLocalParaguayPhone(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  const d = digitsOnly(value);
  if (d.length === 12 && d.startsWith(COUNTRY_CODE)) return formatParaguayPhone(`0${d.slice(3)}`);
  return value;
}

/**
 * Converts a complete local Paraguay number to the digits-only `<countrycode><number>` shape
 * WhatsApp's `wa.me/<phone>` links require (e.g. "(0981) 123-456" -> "595981123456"). Returns
 * null when the input isn't a complete local number, so callers can fall back to the generic
 * `wa.me/?text=` composer.
 */
export function toWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = digitsOnly(raw);
  if (!isCompleteParaguayPhone(d)) return null;
  return `${COUNTRY_CODE}${d.slice(1)}`;
}
