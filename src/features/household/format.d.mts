export type Amount = { numerator: string; denominator: string };
export function moveWeek(monday: string, weeks: number): string;
export function readAmount(input: string): Amount | null;
export function showAmount(amount: Amount | null): string;
