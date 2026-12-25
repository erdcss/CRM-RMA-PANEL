/** Official check digits for a Turkish tax number (VKN, 10 digits). */
export function isValidVknChecksum(value: string): boolean {
  if (!/^\d{10}$/.test(value)) return false;

  const digits = value.split("").map(Number);
  const control = digits[9];
  const weighted = digits.slice(0, 9).map((digit, index) => {
    const shifted = (digit + 9 - index) % 10;
    if (shifted === 9) return 9;
    return (shifted * 2 ** (9 - index)) % 9;
  });

  const total = weighted.reduce((sum, item) => sum + item, 0);
  const expected = (10 - (total % 10)) % 10;
  return expected === control;
}
/** Official check digits for a Turkish identity number (TCKN, 11 digits). */
export function isValidTcknChecksum(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = value.split("").map(Number);
  const tenth = ((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10;
  return (tenth + 10) % 10 === d[9] && d.slice(0, 10).reduce((sum, digit) => sum + digit, 0) % 10 === d[10];
}
/** Returns the digits of a valid VKN/TCKN, or null. */
export function normalizeTaxNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s.-]/g, "");
  return isValidVknChecksum(digits) || isValidTcknChecksum(digits) ? digits : null;
}
