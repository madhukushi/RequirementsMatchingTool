/** "Loan status" becomes "loanStatus". Letters and digits only, so the key is safe in a column name or a JSON path. */
export function camelKey(label: string): string {
  const words = label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const [first = '', ...rest] = words;
  const key =
    first.toLowerCase() + rest.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
  return /^[0-9]/.test(key) ? `n${key}` : key;
}

/**
 * A key made from the label that is not in `used`. A key is never reused for a different meaning (docs/03), so the
 * caller passes every key that has ever been used. A label with no letters (for example Tamil only) gets `fallback`.
 */
export function uniqueKey(label: string, used: ReadonlySet<string>, fallback: string): string {
  const base = camelKey(label) || fallback;
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}
