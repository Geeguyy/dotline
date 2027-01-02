// The tools that come with the app: small things code does better than an AI, each with what goes in and what comes out. Nothing here asks an AI, opens a file or goes out of this machine.
// A tool gives lines, "name: value", which a later step reads or which are the answer itself.
import { readTable } from '../csv.ts';
import { pricesIn } from './rules.ts';

export type Line = [string, string];
/** ok: false = it did not do its part, and the step fails; empty: there is nothing of that kind, which is no fault */
export type ToolResult = { ok: boolean; lines: Line[]; said: string; empty?: true };
export type Param = { id: string; name: string; kind: 'text' | 'number'; must: boolean };
/** one thing extract looks for: words (value ← any of these) · model (letters and digits together) · number (four digits or more) · price · date */
export type Find = { name: string; take: 'words' | 'model' | 'number' | 'price' | 'date'; words?: { value: string; any: string[] }[]; other?: string; must?: boolean };
export type Settings = { finds?: Find[]; table?: string; key?: string; how?: Compare; trim?: boolean; least?: number; most?: number; notEnd?: string[] };
/** how the app counts characters, here and in every limit of a step: one for each character of Unicode, so a Thai vowel above or below and a tone mark count one each */
export const COUNTED = 'นับทีละตัวอักษรอย่างที่แอปนับทุกที่: สระบน สระล่าง และวรรณยุกต์ของไทยนับเป็นหนึ่งตัวด้วย';
export type BuiltIn = { id: string; name: string; what: string; in: Param[]; out: string; sets: string; run: (given: Record<string, string>, set: Settings, now?: Date, lang?: 'th' | 'en', words?: Own) => ToolResult };
/** the words a tool itself puts where a value stands */
type Own = { none: string; yes: string; no: string };
const OWN: Record<'th' | 'en', Own> = { th: { none: 'ไม่พบ', yes: 'เป็นไปตามที่บอก', no: 'ไม่เป็นตามที่บอก' }, en: { none: 'not found', yes: 'as asked', no: 'not as asked' } };
/** in the language of whoever reads the answer. A workflow or a test case that holds one of the Thai words was written for them (a rule, a word that must be there), so it goes on getting them */
export const ownWords = (lang: 'th' | 'en', ...kept: unknown[]): Own => OWN[lang === 'en' && !Object.values(OWN.th).some((w) => JSON.stringify(kept).includes(w)) ? 'en' : 'th'];

const arabic = (t: string): string => t.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50)), low = (t: string): string => t.toLowerCase();
const COMPARE = { '<=': 'ไม่เกิน', '<': 'น้อยกว่า', '>=': 'ไม่น้อยกว่า', '>': 'มากกว่า', '=': 'เท่ากับ' } as const;
export type Compare = keyof typeof COMPARE;
export const COMPARES = COMPARE;
// a number is always taken whole. Nothing here says what may not stand behind it: a pattern that does steps back a digit and reads 1290Baht as 129
const NUMBERS = /(?:(?<![A-Za-z\d-])-฿?)?(?:(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?:[eE]\+\d+)?|(?<![^\s(฿-])\.\d+)/g;
const CODES = /(?<![A-Za-z\d.,-])[A-Za-z\d.,-]*[A-Za-z]-?\d[A-Za-z\d.,-]*/g; // A1290, SRK-10YXP, 2x500: digits in them are no number
// 08-1234-5678, 0812345678, 2026-12-28 · and 5k, 2 พัน, 1.5 ล้าน, whose number is another one than its digits
const UNSURE = [/(?<!\d)\d+(?:[-–—]\d+){2,}/, /(?<![\d.,])0\d{8,9}(?!\d)/, /\+\d{9,}/, /\d\s*(?:ร้อย|พัน(?!ธ)|หมื่น|แสน|ล้าน|[kKM](?![A-Za-z]))/];
/** every number that stands there, each once: with "890 ถึง 900" nobody can say which one is meant. unsure: digits that are no plain number */
export function numbersOf(t: string): { all: number[]; unsure: boolean } {
  const text = arabic(t).replaceAll('−', '-').replace(CODES, ' ');
  return { all: [...new Set((text.match(NUMBERS) ?? []).map((x) => Number(x.replace(/[,฿]/g, ''))).filter(Number.isFinite))], unsure: UNSURE.some((r) => r.test(text)) };
}
/** the values of the key column that stand in more than one row with other words beside them: only the first would ever be found */
export function twiceIn(rows: string[][], at: number): string[] { const plain = (x: string) => low(arabic(x)).replace(/\s+/g, ''), by = Map.groupBy(rows.filter((r) => plain(r[at] ?? '')), (r) => plain(r[at])); return [...by.values()].filter((g) => new Set(g.map((r) => JSON.stringify(r.map((c) => c.trim())))).size > 1).map((g) => g[0][at]); }
/** FTKM12, SRK-10YXP, CS-PU12: letters and digits in one word, at least two of them digits. An order number with letters in front of it is one too */
export const MODEL = /(?<![A-Za-z0-9])(?=[A-Za-z0-9-]*\d[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z]{1,8}-?[A-Za-z0-9]*\d[A-Za-z0-9-]{0,14}(?![A-Za-z0-9])/;
const DATE = /\b\d{1,2}\s*(?:ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)(?:\s*\d{2,4})?|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/;
/** the word stands in the text; a short word of our letters only as a word of its own ("LG" is not in "ALGO") */
const has = (text: string, word: string): boolean => { const w = low(word.trim()); if (!w) return false; if (!/^[a-z0-9 -]+$/.test(w)) return text.includes(w); return new RegExp(`(?<![a-z0-9])${w.replace(/[-]/g, '\\-')}(?![a-z0-9])`).test(text); };

function find(f: Find, asked: string): string | null {
  const text = arabic(asked);
  if (f.take === 'words') return (f.words ?? []).find((w) => [w.value, ...w.any].some((x) => has(low(text), x)))?.value ?? null;
  if (f.take === 'price') { const p = pricesIn(text)[0]; return p === undefined ? null : Number(p).toLocaleString('en'); }
  return (f.take === 'model' ? MODEL : f.take === 'date' ? DATE : /(?<![\d.,])\d{4,}(?![\d,])/).exec(text)?.[0] ?? null;
}

export const BUILT_IN: BuiltIn[] = [
  { id: 'today', name: 'วันนี้', what: 'บอกวันที่และเวลาตอนที่งานทำ ตามเวลาไทย', in: [], out: 'วันที่ · วัน · เวลา', sets: '',
    run: (_given, _set, now = new Date(), lang = 'th') => { const say = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'th-TH', { timeZone: 'Asia/Bangkok', ...o }).format(now); const lines: Line[] = [['วันที่', say({ day: 'numeric', month: 'long', year: 'numeric' })], ['วัน', say({ weekday: 'long' })], ['เวลา', say({ hour: '2-digit', minute: '2-digit', hour12: false })]]; return { ok: true, lines, said: lines.map((l) => l[1]).join(' ') }; } },
  { id: 'extract', name: 'ดึงข้อมูลจากข้อความ', what: 'หาสิ่งที่บอกไว้ในข้อความ เช่น ยี่ห้อ รุ่น หรือความเร่งด่วน ด้วยรายการคำของคุณ', in: [{ id: 'text', name: 'ข้อความ', kind: 'text', must: true }], out: 'หนึ่งบรรทัดต่อหนึ่งสิ่งที่หา', sets: 'finds',
    run: (given, { finds = [] }, _now, _lang, words = OWN.th) => {
      const found = finds.map((f) => ({ f, value: find(f, given.text ?? '') })), lost = found.filter((x) => x.value === null && x.f.must);
      return { ok: !lost.length, lines: found.map(({ f, value }): Line => [f.name, value ?? (f.other?.trim() || words.none)]), said: lost.length ? `ไม่พบ${lost.map((x) => x.f.name).join(', ')}ในข้อความ` : `หาพบ ${found.filter((x) => x.value !== null).length} จาก ${found.length} อย่าง` };
    } },
  { id: 'table-lookup', name: 'ค้นในตาราง', what: 'หาแถวที่ตรงจากตารางที่วางไว้ในขั้นนี้ ตารางติดไปกับรุ่น จึงไม่เปลี่ยนเอง', in: [{ id: 'value', name: 'ค่าที่ใช้หา', kind: 'text', must: true }], out: 'ทุกคอลัมน์ของแถวที่ตรง', sets: 'table',
    run: (given, { table = '', key = '' }) => {
      const [heads = [], ...rows] = readTable(table), at = key ? heads.indexOf(key) : 0, plain = (x: string) => low(arabic(x)).replace(/\s+/g, ''), asked = plain(given.value ?? '');
      if (at < 0) return { ok: false, lines: [], said: `ตารางไม่มีคอลัมน์ "${key}"` };
      // the whole value first; else the longest one that stands in what was given ("แอร์ FTKM12 ไม่เย็น" finds FTKM12)
      const row = rows.find((r) => plain(r[at] ?? '') === asked) ?? rows.filter((r) => plain(r[at] ?? '').length > 1 && asked.includes(plain(r[at]))).sort((a, b) => b[at].length - a[at].length)[0];
      return row ? { ok: true, lines: heads.map((h, i): Line => [h, row[i] ?? '']).filter(([h, v]) => h && v), said: `พบแถว "${row[at]}"` } : { ok: false, empty: true, lines: [], said: 'ไม่มีในตาราง' };
    } },
  { id: 'compare-numbers', name: 'เทียบตัวเลข', what: 'เทียบเลขสองตัว ถ้าไม่เป็นตามที่บอก ขั้นนี้ไม่ผ่าน', in: [{ id: 'left', name: 'เลขที่จะตรวจ', kind: 'number', must: true }, { id: 'right', name: 'เทียบกับ', kind: 'number', must: true }], out: 'ผลเทียบ', sets: 'how',
    run: (given, { how = '<=' }, _now, _lang, words = OWN.th) => {
      const [left, right] = [numbersOf(given.left ?? ''), numbersOf(given.right ?? '')], names = [[left, 'เลขที่จะตรวจ'], [right, 'เลขที่เทียบกับ']] as const, none = names.find(([x]) => !x.all.length), odd = names.find(([x]) => x.unsure), many = names.find(([x]) => x.all.length > 1);
      if (none) return { ok: false, lines: [], said: `ไม่พบตัวเลขใน${none[1]}` };
      if (odd) return { ok: false, lines: [], said: `${odd[1]}มีเบอร์โทร วันที่ หรือเลขย่ออย่าง 5k ใส่เป็นตัวเลขเต็มตัวเดียว` };
      if (many) return { ok: false, lines: [], said: `${many[1]}มีหลายตัวเลข (${many[0].all.slice(0, 4).map((x) => x.toLocaleString('en')).join(', ')}) บอกไม่ได้ว่าใช้ตัวไหน` };
      const a = left.all[0], b = right.all[0];
      const yes = { '<=': a <= b, '<': a < b, '>=': a >= b, '>': a > b, '=': a === b }[how], n = (x: number) => x.toLocaleString('en');
      return { ok: yes, lines: [['ผลเทียบ', yes ? words.yes : words.no]], said: `${n(a)} ${yes ? '' : 'ไม่ได้'}${COMPARE[how]} ${n(b)}` };
    } },
  { id: 'text-rule', name: 'ตรวจข้อความตามกฎ', what: `ตัดช่องว่างหัวท้าย นับตัวอักษร แล้วบอก PASS เมื่ออยู่ในช่วงที่ตั้ง FAIL เมื่อว่าง สั้นหรือยาวเกิน หรือลงท้ายด้วยสิ่งที่ห้าม FAIL เป็นคำตอบ ไม่ใช่ขั้นที่พัง ${COUNTED}`, in: [{ id: 'text', name: 'ข้อความ', kind: 'text', must: false }], out: 'Result: PASS หรือ FAIL · Characters: จำนวน · Reason: เหตุผล', sets: 'rule',
    run: (given, { trim = true, least = 1, most = 60, notEnd = [] }) => {
      const text = trim ? (given.text ?? '').trim() : given.text ?? '', n = [...text].length, end = notEnd.find((e) => e && text.endsWith(e));
      const why = !n ? 'empty' : n < least ? `${n} characters, under ${least}` : n > most ? `${n} characters, over ${most}` : end ? `ends with "${end}"` : `${n} characters, within ${least}–${most}`, pass = n > 0 && n >= least && n <= most && !end;
      return { ok: true, lines: [['Result', pass ? 'PASS' : 'FAIL'], ['Characters', String(n)], ['Reason', why]], said: `${pass ? 'PASS' : 'FAIL'}: ${why}` };
    } },
];
export const builtIn = (id: string): BuiltIn | undefined => BUILT_IN.find((t) => t.id === id);

const twiceWords = (all: string[]): string | null => (all.length ? `${all.slice(0, 3).map((x) => `"${x}"`).join(', ')}${all.length > 3 ? ` และอีก ${all.length - 3} ค่า` : ''} มีหลายแถวที่บอกไม่เหมือนกัน จะได้แถวแรกเสมอ เหลือไว้แถวเดียวก่อน` : null);
/** what is wrong with the settings of a tool, in words for its maker, or null */
export function wrongSettings(id: string, set: Settings): string | null {
  if (id === 'extract') {
    const finds = Array.isArray(set.finds) ? set.finds : [];
    if (!finds.length) return 'บอกก่อนว่าให้หาอะไร';
    if (finds.length > 20 || finds.some((f) => !f?.name?.trim() || f.name.length > 40 || /[:：\n]/.test(f.name))) return 'แต่ละอย่างที่หาต้องมีชื่อสั้นๆ ไม่มีเครื่องหมาย :';
    if (new Set(finds.map((f) => f.name.trim())).size < finds.length) return 'มีสองอย่างที่ชื่อเดียวกัน';
    const bare = finds.find((f) => !['words', 'model', 'number', 'price', 'date'].includes(f.take) || (f.take === 'words' && !(Array.isArray(f.words) && f.words.length && f.words.every((w) => w?.value?.trim() && Array.isArray(w.any)))));
    return bare ? `"${bare.name}" ยังไม่ได้บอกคำที่ใช้หา` : null;
  }
  if (id === 'table-lookup') {
    if (typeof set.table !== 'string' || !set.table.trim()) return 'วางตารางก่อน';
    if (set.table.length > 100_000) return 'ตารางใหญ่เกิน 100 KB ให้ผู้ดูแลต่อเป็นตารางของโปรเจกต์แทน';
    try { const [heads = [], ...rows] = readTable(set.table); return !rows.length ? 'ตารางมีแต่หัวคอลัมน์' : set.key && !heads.includes(set.key) ? `ตารางไม่มีคอลัมน์ "${set.key}"` : twiceWords(twiceIn(rows, set.key ? heads.indexOf(set.key) : 0)); } catch (error) { return (error as Error).message; }
  }
  if (id === 'text-rule') {
    const whole = (x: unknown) => x === undefined || (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 100_000), least = set.least ?? 1, most = set.most ?? 60;
    if (!whole(set.least) || !whole(set.most)) return 'จำนวนตัวอักษรต้องเป็นเลขเต็ม 0 ถึง 100,000';
    if (least > most) return `น้อยสุด ${least} มากกว่ามากสุด ${most}`;
    if (set.notEnd !== undefined && (!Array.isArray(set.notEnd) || set.notEnd.length > 10 || set.notEnd.some((e) => typeof e !== 'string' || !e || [...e].length > 5))) return 'สิ่งที่ห้ามลงท้ายต้องสั้น ไม่เกิน 5 ตัวอักษรต่อข้อ ไม่เกิน 10 ข้อ';
    return null;
  }
  if (id === 'compare-numbers') return Object.hasOwn(COMPARE, String(set.how)) ? null : 'เลือกวิธีเทียบ';
  return null;
}
