/**
 * Thousands separator for identity-document numbers on the invoice form:
 * RUC "80000005-6" → "80.000.005-6", Cédula "2254296" → "2.254.296".
 * The dots are display only: `stripDocumentSeparators` takes them out before validating or sending.
 */

const NUMERIC_LIKE = /^[\d.]*(-\d*)?$/;

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Document types whose number is purely numeric (and so gets the separator). */
export function usesThousandsSeparator(documentType: string): boolean {
  return documentType === "RUC" || documentType === "CEDULA_PARAGUAYA";
}

/**
 * Formats what the user typed or pasted. Anything that is not numeric-like (letters, other symbols)
 * is left untouched so the validation can report it instead of it being silently dropped.
 */
export function formatDocumentNumber(documentType: string, raw: string): string {
  if (!usesThousandsSeparator(documentType)) return stripDocumentSeparators(raw);
  if (!NUMERIC_LIKE.test(raw)) return raw;
  const hyphen = raw.indexOf("-");
  if (hyphen < 0) return groupThousands(raw.replace(/\./g, ""));
  if (documentType !== "RUC") return groupThousands(raw.slice(0, hyphen).replace(/\./g, ""));
  const body = raw.slice(0, hyphen).replace(/\./g, "");
  const checkDigit = raw.slice(hyphen + 1).replace(/-/g, "");
  return `${groupThousands(body)}-${checkDigit}`;
}

export function stripDocumentSeparators(value: string): string {
  return value.replace(/\./g, "");
}
