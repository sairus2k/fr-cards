export function plural(n: number, one: string, few: string, many: string): string {
  const last = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}
