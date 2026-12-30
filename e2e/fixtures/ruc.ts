/** A RUC with its real módulo 11 check digit: the app rejects any other. */
export function rucFor(base: string | number): string {
  const digits = String(base);
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * weight;
    weight = weight === 11 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return `${digits}-${rest > 1 ? 11 - rest : 0}`;
}
