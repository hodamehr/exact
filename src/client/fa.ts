const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function fa(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => FA_DIGITS[Number(digit)]);
}
