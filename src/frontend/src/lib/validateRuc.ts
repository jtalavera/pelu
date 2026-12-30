/** Paraguay RUC: digits, hyphen, digits (e.g. 80000005-6). */
const PARAGUAY_RUC_PATTERN = /^\d+-\d+$/;

export function validateRuc(ruc: string): boolean {
  return PARAGUAY_RUC_PATTERN.test(ruc.trim());
}

/**
 * True for a well-formed RUC whose check digit is not the módulo 11 of its number, which SIFEN
 * rejects. A badly formed value is `validateRuc`'s business.
 */
export function hasWrongRucCheckDigit(ruc: string): boolean {
  if (!validateRuc(ruc)) return false;
  const [base, digit] = ruc.trim().split("-");
  let sum = 0;
  let weight = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    sum += Number(base[i]) * weight;
    weight = weight === 11 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return digit !== String(rest > 1 ? 11 - rest : 0);
}
