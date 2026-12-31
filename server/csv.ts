// A table as people have it: a CSV from Excel, Sheets or a system (comma, semicolon or tab), or cells copied out of a sheet. And the table the app gives back.
import { Refusal } from './util.ts';
// a cell that begins like a formula is only words when somebody opens the file in a spreadsheet
const cellOf = (x: string): string => { const safe = /^[=+@\t\r]|^-\D/.test(x) ? `'${x}` : x; return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; };
export const writeCsv = (rows: string[][]): string => `\uFEFF${rows.map((r) => r.map(cellOf).join(',')).join('\n')}\n`;

export const MOST_COLUMNS = 40;
/** what parts the cells: the sign that stands most often in the first line, outside quotes */
export function signOf(text: string): string {
  let quoted = false; const n: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (const c of text) { if (c === '"') quoted = !quoted; else if (c === '\n' && !quoted) break; else if (!quoted && c in n) n[c] += 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(n).sort((a, b) => b[1] - a[1])[0][0] : ',';
}
/** rows of cells; quotes, and line ends inside them, are read. A row with nothing in it is no row */
export function readTable(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), sign = signOf(s), rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const end = () => { row.push(cell.trim()); cell = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sign) end();
    else if (c === '\n') { end(); rows.push(row); row = []; }
    else cell += c;
  }
  if (quoted) throw new Refusal('อ่านตารางไม่ออก มีเครื่องหมายคำพูด (") ที่เปิดแล้วไม่ปิด');
  if (cell || row.length) { end(); rows.push(row); }
  const full = rows.filter((r) => r.some(Boolean));
  if (full.some((r) => r.length > MOST_COLUMNS)) throw new Refusal(`ตารางมีเกิน ${MOST_COLUMNS} คอลัมน์`);
  return full;
}
