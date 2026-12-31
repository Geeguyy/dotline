// What a "check" step can look at, each a rule of code with no AI. The maker picks them from a list; the words of a finding are read by whoever sent the job.
import { checkLength, type CheckResult } from '../checks.ts';

export type Rule =
  | { rule: 'banned'; words: string[] }
  | { rule: 'contains'; words: string[] }
  | { rule: 'length'; max: number; min?: number }
  | { rule: 'fields-present'; fields: string[] }
  | { rule: 'names-a-note' }
  | { rule: 'only-listed'; note: string; what?: 'price' | 'number' }
  | { rule: 'same-numbers' }
  | { rule: 'timed-rows'; within: string; apart?: string } // every line begins with two times, inside those of one field of the form and clear of those of another
  | { rule: 'ai-reads'; text: string }; // the one that asks an AI (made.ts); on the stand-in it says "not judged"

export type Seen = { answer: string; input: Record<string, string>; message: string; notes: Record<string, { text: string }>; named: string[]; names?: Record<string, string> }; // names: the fields of the form, by id

const arabic = (text: string): string => text.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
const low = (text: string): string => text.toLowerCase();
/** numbers of six digits or more, as one string each, however they were grouped: "100-245" is 100245. A price with commas is no such number */
export const longNumbers = (text: string): string[] => [...arabic(text).matchAll(/(?<![\d,.])\d(?:[ -]?\d){5,}(?!\d|,\d)/g)].map((m) => m[0].replace(/\D/g, ''));
const NUMBER = '\\d[\\d,]*(?:\\.\\d+)?', plain = (n: string): string => String(Number(n.replaceAll(',', '')));

// ---------- a price as people write it ----------
// 199 บาท · 199.- · 199,- · 199 บ. · ฿199 · 199 THB · ๑๙๙ บาท · 1,290 บาท · 2 พันบาท · สองร้อยบาท · 300–500 บาท · and with no unit at all: ราคา 199 ค่ะ · ค่าส่ง 50
const N = '\\d+(?:,\\d{3})*(?:\\.\\d+)?', TO = '\\s*(?:-|–|—|ถึง|to)\\s*', AFTER = '(?:\\s*(?:บาท|฿|baht\\b|thb\\b|บ\\.|บ(?![\\u0E00-\\u0E7Fa-z]))|[.,][-–—](?!\\d))';
const WITH_UNIT = new RegExp(`(?:฿|\\bthb|\\bbaht)\\s*(${N})(?:${TO}(${N}))?|(?<![\\d.,])(${N})(?:${TO}(${N}))?${AFTER}`, 'giu');
const TIMES: Record<string, number> = { ร้อย: 100, พัน: 1000, k: 1000, หมื่น: 10_000, แสน: 100_000, ล้าน: 1_000_000 }, MANY = new RegExp(`(?<![\\d.,])(${N})\\s*(${Object.keys(TIMES).join('|')})\\s*(?:บาท|฿|บ\\.)`, 'giu');
const DIGITS: Record<string, number> = { ศูนย์: 0, หนึ่ง: 1, เอ็ด: 1, สอง: 2, ยี่: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9 }, PLACES: Record<string, number> = { สิบ: 10, ร้อย: 100, พัน: 1000, หมื่น: 10_000, แสน: 100_000 }, SAID = `(?:${[...Object.keys(DIGITS), ...Object.keys(PLACES), 'ล้าน'].join('|')})`, SPOKEN = new RegExp(`(?<!\\d\\s?|${SAID})((?:${SAID}\\s?)+)บาท`, 'gu');
/** สองพันห้าร้อย → 2500 */
function spoken(words: string): number {
  let all = 0, n: number | null = null;
  for (const [w] of words.matchAll(new RegExp(SAID, 'gu'))) {
    if (w in DIGITS) n = DIGITS[w]; else if (w === 'ล้าน') { all = (all + (n ?? 0) || 1) * 1_000_000; n = null; } else { all += (n ?? 1) * PLACES[w]; n = null; }
  }
  return all + (n ?? 0);
}
// words that a number after them is the price of, though nothing says บาท; what ends that; and what makes a number something else
const LEADS = /ราคา|มัดจำ|จ่าย|ชำระ|ค่า(?:จัด|ขน)?(?:ส่ง|ตรวจ|บริการ|ซ่อม|แรง|อะไหล่|ธรรมเนียม|เรียน|เดินทาง|รักษา|ยา|ห้อง|เช่า|ปรับ|ติดตั้ง|ล้าง|น้ำยา|เช็[กค]|แพทย์|สมัคร|สินค้า|ใช้จ่าย)/gu;
const ENDS = /\n|คำสั่งซื้อ|ออเดอร์|order|เลขที่|เลข|บัญชี|รุ่น|โทร|เบอร์|วันที่|ภายใน|งวดที่|ข้อที่|นัด|http/iu;
const OTHER = /^\s*(?:วัน|ชั่วโมง|ชม|นาที|วินาที|เดือน|ปี|สัปดาห์|ครั้ง|ชิ้น|ใบ|ตัว|เครื่อง|คน|ท่าน|ซี่|เม็ด|แบบ|สาขา|ขั้น|ข้อ|รายการ|งวด|รอบ|โมง|น\.|%|เปอร์|ซม|เซน|มม|เมตร|ม\.|กก|กิโล|กรัม|ลิตร|บีทียู|btu|วัตต์|[:/]\d)/iu;
/** ราคา 199 ค่ะ · ราคา 2 ชิ้น 399: the first number after the word that is not of something else */
function unsaid(text: string): string[] {
  return [...text.matchAll(LEADS)].flatMap((m) => {
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 50), end = ENDS.exec(rest)?.index ?? rest.length;
    for (const n of rest.matchAll(new RegExp(`(?<![\\d.,])(${N})(?:${TO}(${N}))?`, 'gu'))) {
      if (n.index >= end) return [];
      const next = text.slice(m.index + m[0].length + n.index + n[0].length), times = /^\s*(ร้อย|พัน|หมื่น|แสน|ล้าน|k\b)/iu.exec(next);
      if (times) return [String(Math.round(Number(plain(n[1])) * TIMES[times[1].toLowerCase()]))];
      if (!OTHER.test(next)) return [n[1], n[2]].filter(Boolean);
    }
    return [];
  });
}
/** every price in a text, as plain numbers, each once */
export function pricesIn(asked: string): string[] {
  const text = arabic(asked);
  return [...new Set([...[...text.matchAll(WITH_UNIT)].flatMap((m) => [m[1], m[2], m[3], m[4]]).filter(Boolean).map(plain), ...[...text.matchAll(MANY)].map((m) => String(Math.round(Number(plain(m[1])) * TIMES[m[2].toLowerCase()]))), ...[...text.matchAll(SPOKEN)].map((m) => String(spoken(m[1]))), ...unsaid(text).map(plain)])];
}
// ---------- lines that begin with two times ----------
const CLOCK = '(?:\\d{1,2}:)?\\d{1,3}(?::\\d{2})?(?:\\.\\d{1,3})?', ROW = new RegExp(`^\\s*(?:[-*•]\\s+|\\d{1,3}[.)]\\s+)?(${CLOCK})\\s*(?:-|–|—|ถึง)\\s*(${CLOCK})(?![\\d.:])`);
const secondsOf = (t: string): number => t.split(':').reduce((n, x) => n * 60 + Number(x), 0);
export type Span = { from: number; to: number; line: number };
/** "12.40–15.20 พูดซ้ำ" or "1:02.5-1:04": the two times in seconds of each line; a line without them is told by its number */
export function spansIn(text: string): { spans: Span[]; bad: number[] } {
  const spans: Span[] = [], bad: number[] = [];
  arabic(text).split('\n').forEach((l, i) => { if (!l.trim()) return; const m = ROW.exec(l), from = m ? secondsOf(m[1]) : NaN, to = m ? secondsOf(m[2]) : NaN; if (m && to > from) spans.push({ from, to, line: i + 1 }); else bad.push(i + 1); });
  return { spans, bad };
}
const NEAR = 0.0005; // two times written alike are the same
const numbersIn = (text: string): string[] => [...arabic(text).matchAll(new RegExp(NUMBER, 'g'))].map((m) => plain(m[0]));
/** the words stand there as they are, and not inside a longer number: 500 is not in 1,500 */
const whole = (text: string, v: string): boolean => { for (let i = text.indexOf(v); i >= 0; i = text.indexOf(v, i + 1)) if (!(/^\d/.test(v) && /\d[.,]?$/.test(text.slice(0, i))) && !(/\d$/.test(v) && /^[.,]?\d/.test(text.slice(i + v.length)))) return true; return false; };
const quote = (list: string[]): string => list.map((w) => `“${w}”`).join(', ');

export function checkRule(rule: Exclude<Rule, { rule: 'ai-reads' }>, seen: Seen): CheckResult {
  const { answer } = seen, ok = (detail: string): CheckResult => ({ ok: true, detail }), no = (detail: string): CheckResult => ({ ok: false, detail });
  switch (rule.rule) {
    case 'banned': { const found = rule.words.filter((w) => w.trim() && low(answer).includes(low(w.trim()))); return found.length ? no(`มีคำที่ห้ามใช้: ${quote(found)}`) : ok('ไม่พบคำที่ห้ามใช้'); }
    case 'contains': {
      // "field:<id>" is what the person put in that field of the form, letter for letter; an empty one can be found nowhere, so it never passes
      const one = (x: string): string => low(x).replace(/\s+/g, ' ').trim(), lost = rule.words.filter((w) => w.trim()).flatMap((w) => { const id = /^field:(.+)$/.exec(w)?.[1]; if (!id) return low(answer).includes(low(w.trim())) ? [] : [w]; const v = one(seen.input[id] ?? ''); return v && whole(one(answer), v) ? [] : [`${seen.names?.[id] ?? id}: ${v ? seen.input[id].trim() : '-'}`]; }); return lost.length ? no(`ไม่มีคำที่ต้องมี: ${quote(lost)}`) : ok(`มีคำที่ต้องมีครบ ${rule.words.length} คำ`); }
    case 'length': { const n = [...answer].length; return rule.min && n < rule.min ? no(`${n} ตัวอักษร สั้นกว่า ${rule.min}`) : checkLength(answer, rule.max); }
    case 'fields-present': { const lost = rule.fields.filter((f) => !(seen.input[f] ?? '').trim()); return lost.length ? no(`ยังไม่ได้กรอก: ${lost.map((f) => seen.names?.[f] ?? f).join(', ')}`) : ok('กรอกครบ'); }
    case 'names-a-note': {
      const made = seen.named.filter((n) => !seen.notes[n]);
      return made.length ? no(`อ้างโน้ตที่ไม่มีอยู่: ${quote(made)}`) : seen.named.length ? ok(`อ้างโน้ตที่มีอยู่จริง: ${seen.named.join(', ')}`) : no('คำตอบไม่ได้บอกว่ามาจากโน้ตไหน');
    }
    case 'only-listed': {
      const note = seen.notes[rule.note], price = rule.what !== 'number';
      if (!note) return no(`ไม่พบโน้ต "${rule.note}" ที่ใช้เทียบ`);
      const said = [...new Set(price ? pricesIn(answer) : numbersIn(answer))], listed = new Set([...numbersIn(note.text), ...pricesIn(note.text)]), strange = said.filter((n) => !listed.has(n)), what = price ? 'ราคา' : 'ตัวเลข';
      return strange.length ? no(`${what} ${strange.join(', ')} ไม่มีในโน้ต "${rule.note}"`) : ok(said.length ? `${what} ${said.join(', ')} มีในโน้ต "${rule.note}"` : price ? 'ไม่พบตัวเลขที่เป็นราคา' : 'ไม่ได้บอกตัวเลข');
    }
    case 'timed-rows': {
      const { spans, bad } = spansIn(answer), all = spansIn(seen.input[rule.within] ?? '').spans, kept = rule.apart ? spansIn(seen.input[rule.apart] ?? '').spans : [], name = (f: string) => seen.names?.[f] ?? f, last = Math.max(...all.map((s) => s.to));
      if (bad.length) return no(`แถวที่ ${bad.join(', ')} ไม่ได้ขึ้นต้นด้วยเวลาเริ่มและเวลาจบ เช่น 12.40–15.20`);
      if (!all.length) return no(`ช่อง "${name(rule.within)}" ไม่มีเวลาให้เทียบ`);
      const out = spans.filter((s) => s.to > last + NEAR), over = spans.filter((s) => kept.some((k) => s.from < k.to - NEAR && s.to > k.from + NEAR)), twice = spans.filter((s, i) => spans.some((x, n) => n < i && s.from < x.to - NEAR && s.to > x.from + NEAR)), at = (list: Span[]) => list.map((s) => s.line).join(', ');
      return over.length ? no(`แถวที่ ${at(over)} ทับช่วงใน "${name(rule.apart!)}"`) : out.length ? no(`แถวที่ ${at(out)} เลยเวลาสุดท้ายใน "${name(rule.within)}"`) : twice.length ? no(`แถวที่ ${at(twice)} ทับกับแถวอื่น`) : ok(spans.length ? `เวลาของ ${spans.length} แถวอยู่ในช่วงที่มีจริง${kept.length ? ` และไม่ทับช่วงใน "${name(rule.apart!)}"` : ''}` : 'ไม่มีแถว');
    }
    case 'same-numbers': {
      const given = new Set(longNumbers([seen.message, ...Object.values(seen.input)].join('\n'))), said = [...new Set(longNumbers(answer))], strange = said.filter((n) => !given.has(n));
      return strange.length ? no(`เลข ${strange.join(', ')} ไม่มีในสิ่งที่ส่งมา${given.size ? ` ที่ส่งมาคือ ${[...given].join(', ')}` : ''}`) : ok(said.length ? `เลข ${said.join(', ')} ตรงกับที่ส่งมา` : 'ไม่ได้บอกเลขยาว');
    }
  }
}

/** what is wrong with a rule as it was written, in words for its maker, or null */
export function wrongRule(rule: any, notes: string[], fields: string[]): string | null {
  const words = (x: unknown): boolean => Array.isArray(x) && x.length > 0 && x.length <= 200 && x.every((w) => typeof w === 'string' && w.trim().length > 0 && w.length <= 100);
  switch (rule?.rule) {
    case 'banned': return words(rule.words) ? null : 'ใส่คำที่ห้ามใช้อย่างน้อยหนึ่งคำ';
    case 'contains': return words(rule.words) ? null : 'ใส่คำที่ต้องมีอย่างน้อยหนึ่งคำ';
    case 'length': return Number.isInteger(rule.max) && rule.max > 0 && rule.max <= 20_000 && (rule.min === undefined || (Number.isInteger(rule.min) && rule.min >= 0 && rule.min <= rule.max)) ? null : 'บอกความยาวมากสุดเป็นตัวเลข';
    case 'fields-present': return words(rule.fields) && rule.fields.every((f: string) => fields.includes(f)) ? null : 'เลือกช่องของฟอร์มที่ต้องกรอก';
    case 'only-listed': return notes.includes(rule.note) ? null : 'เลือกโน้ตที่มีราคาหรือตัวเลขไว้เทียบ';
    case 'ai-reads': return typeof rule.text === 'string' && rule.text.trim() && rule.text.length <= 2000 ? null : 'เขียนว่าให้ AI ดูอะไร';
    case 'timed-rows': return fields.includes(rule.within) && (!rule.apart || (fields.includes(rule.apart) && rule.apart !== rule.within)) ? null : 'เลือกช่องที่มีเวลาไว้เทียบ';
    case 'names-a-note': case 'same-numbers': return null;
    default: return 'แอปไม่รู้จักข้อตรวจนี้';
  }
}
