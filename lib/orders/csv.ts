// Pure CSV helpers (no server imports).

/**
 * Cells that start with = + - @ tab or CR can be executed as formulas by spreadsheet apps
 * (CSV injection). Prefixing a single quote makes them inert text.
 */
export function safeCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((row) => row.map(safeCell).join(','))
  // BOM so Excel opens UTF-8 correctly.
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export function moneyCell(cents: number): string {
  return (cents / 100).toFixed(2)
}
