// Nothing made up. Code can hold a sentence against the words it came from only so far: a number, an address, a known service and a name in capital letters that stand nowhere in them are refused. The rest a person reads before Apply.
// A number word is one only as a whole word that counts something: Thai is written without spaces, so its words are found first (Intl.Segmenter). What points at things that are there ("both", "ทั้งสอง"), names of languages and of file forms are no facts.
export const plain = (x: string): string => x.normalize('NFKC').toLowerCase().replace(/[“”„"'‘’]/g, '').replace(/\s+/g, ' ').trim();
const arabic = (x: string): string => x.replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)));
const FORM = /\b(?:pdf|json|csv|tsv|xml|html|css|markdown|md|txt|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|mp[34]|mov|wav|zip|ya?ml|utf-?8)s?\b|\b(?:word|excel|powerpoint) (?:file|document|sheet)s?\b/gi;
const LIST = /(^|\n)[ \t]*\d{1,2}[.)](?=\s)/g; // the numbers in front of the lines of a list

// ---------- numbers ----------
const digits = (x: string): string[] => [...arabic(x).matchAll(/\d+(?:[.,:/]\d+)*/g)].map((m) => m[0].replace(/,/g, ''));
type Word = { unit?: number; scale?: number }; type Found = { value: number; from: number; to: number };
const EN: Record<string, Word> = { ...Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'].map((x, i) => [x, { unit: i + 1 }])), ...Object.fromEntries(['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'].map((x, i) => [x, { unit: (i + 2) * 10 }])), twice: { unit: 2 },
  ...Object.fromEntries([['dozen', 12], ['hundred', 100], ['thousand', 1000], ['million', 1_000_000]].flatMap(([x, n]) => [[x, { scale: n }], [`${x}s`, { scale: n }]])) };
const TH: Record<string, Word> = { ...Object.fromEntries(['หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'].map((x, i) => [x, { unit: i + 1 }])), เอ็ด: { unit: 1 }, ยี่สิบ: { unit: 20 }, ยี่: { unit: 2 }, สิบ: { scale: 10 }, ร้อย: { scale: 100 }, พัน: { scale: 1000 }, หมื่น: { scale: 10_000 }, แสน: { scale: 100_000 }, ล้าน: { scale: 1_000_000 } };
const TH_TENS = Object.keys(TH), split = (word: string): string[] | null => { const out: string[] = []; let rest = word; while (rest) { const x = TH_TENS.filter((y) => rest.startsWith(y)).sort((a, b) => b.length - a.length)[0]; if (!x) return null; out.push(x); rest = rest.slice(x.length); } return out; };
const valueOf = (words: Word[]): number => { let all = 0, now = 0; for (const w of words) if (w.unit) now += w.unit; else if (w.scale! >= 1_000_000) { all = (all + (now || 1)) * w.scale!; now = 0; } else if (now >= w.scale!) { all += now; now = w.scale!; } else { now = (now % w.scale! || 1) * w.scale!; if (w.scale! >= 10) { all += now; now = 0; } } return all + now; };
const thai = new Intl.Segmenter('th', { granularity: 'word' });
/** what is counted in Thai, for the words that mean something else as well: ร้อยเรียง, พันผ้า, แสนดี, หกหล่น */
const UNIT = /^(?:ตัว|อักษร|คำ|ประโยค|บรรทัด|ย่อหน้า|หน้า|ข้อ|ขั้น|รอบ|ครั้ง|คน|ราย|ท่าน|วัน|คืน|สัปดาห์|อาทิตย์|เดือน|ปี|ชั่วโมง|นาที|วินาที|โมง|ทุ่ม|บาท|สตางค์|ดอลลาร์|เหรียญ|ยูโร|เปอร์|%|ชิ้น|อัน|ใบ|ฉบับ|เล่ม|แผ่น|ภาพ|รูป|คลิป|โพสต์|ไฟล์|รายการ|แบบ|ชุด|กล่อง|ขวด|เท่า|ร้าน|สาขา|แห่ง|จุด|ดาว|คะแนน|กิโล|กรัม|เมตร|เซนติ|ลิตร|องศา|หน่วย|เครื่อง|คัน|หลัง|ห้อง|กว่า|เศษ|ออเดอร์|ลูกค้า)/, DOUBLE = ['ร้อย', 'พัน', 'แสน', 'ล้าน', 'หก', 'ยี่'], DATE = /^(?:วัน|วันที่|เดือน|ปี)$/;
/** the numbers written as words. facts: only those that count something; else every one, for the words the sentence came from */
function spoken(x: string, facts: boolean): number[] {
  const out: number[] = [], en = [...x.toLowerCase().matchAll(/[a-z]+/g)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));
  for (let i = 0; i < en.length; i += 1) {
    const run: Word[] = [], from = i; for (;;) { const w = EN[en[i]?.w], joined = i === from || /^[\s-]*$/.test(x.slice(en[i - 1].end, en[i]?.at)); if (w && joined) { run.push(w); i += 1; } else if (run.at(-1)?.scale && en[i]?.w === 'and' && EN[en[i + 1]?.w]?.unit) i += 1; else break; }
    if (!run.length) continue; i -= 1; const n = valueOf(run); if (facts && run.length === 1 && (n === 1 || (n <= 5 && en[from].w !== 'twice' && (n === 2 ? /^(?:the|these|those|all|both|other)$/ : /^(?:these|those|all)$/).test(en[from - 1]?.w ?? '')))) continue; out.push(n);
  }
  if (!/[ก-๛]/.test(x)) return out;
  const parts = [...thai.segment(x)].map((s) => s.segment).flatMap((s) => (s.trim() ? split(s) ?? [s] : [])); // spaces are left out: a Thai number may stand apart from what it counts
  for (let i = 0; i < parts.length; i += 1) {
    const from = i; while (TH[parts[i]]) i += 1; if (i === from) continue; const run = parts.slice(from, i), n = valueOf(run.map((w) => TH[w])), before = parts[from - 1] ?? '', next = parts[i] ?? ''; i -= 1;
    if (facts) {
      const many = /^(?:หลาย|นับ|กว่า|เกือบ|ละ)$/.test(before), date = before === 'วันที่' || (before === 'ที่' && DATE.test(parts[from - 2] ?? ''));
      if (run.length === 1 && n === 1) continue; if (run.length === 1 && (/^(?:เหลี่ยม|แยก)/.test(next) || (DOUBLE.includes(run[0]) && !many && !UNIT.test(next)))) continue;
      if (!date && n <= 10 && (before === 'ทั้ง' || before === 'ที่' || /^(?:นี้|นั้น|ดังกล่าว)$/.test(parts[i + 2] ?? ''))) continue;
    }
    out.push(n);
  }
  return out;
}
export const numbersIn = (x: string): Set<string> => new Set([...digits(x), ...spoken(x.normalize('NFKC'), false).map(String)]);

// ---------- services, addresses, names ----------
const ADDRESS = /\b(?:https?:\/\/|www\.)\S+|\b[\w.+-]+@[\w-]+\.[\w.-]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|th|dev|app|ai)\b/gi;
/** the same service in Latin and in Thai letters: one of them in the request stands for the other */
const SERVICE: [RegExp, RegExp, string][] = [
  [/(?<![A-Za-z])LINE(?![A-Za-z])|(?<![A-Za-z])line (?:app|oa|official|group)\b/, /(?<!ออน|ออฟ|แอร์|เดด|ไกด์|ไทม์|เฮด|เอาท์|เอาต์|แท็ก|ฮอต|ไปป์|บาย)ไลน์(?!แมน|ผลิต|สินค้า|การ|ประกอบ)/, 'line'], [/\bfacebook\b/i, /เฟซบุ๊?[กค]|เฟสบุ๊?[กค]|เฟซบุ๊ค/, 'facebook'], [/\binstagram\b/i, /อินสตาแกรม|ไอจี/, 'instagram'], [/\btik ?tok\b/i, /ติ๊?[กค]\s?ต[็๊]?อ[กค]/, 'tiktok'], [/\byoutube\b/i, /ยูทู[บป]/, 'youtube'], [/\btwitter\b/i, /ทวิตเตอร์/, 'twitter'],
  [/\bshopee\b/i, /ช[้็]?อปปี้/, 'shopee'], [/\blazada\b/i, /ลาซาด้า/, 'lazada'], [/\bgoogle\b/i, /กูเกิ้?ล/, 'google'], [/\bgmail\b/i, /จีเมล/, 'gmail'], [/\bslack\b/i, /สแล็?[คก]/, 'slack'], [/\bdiscord\b/i, /ดิสคอร์ด/, 'discord'], [/\btelegram\b/i, /เทเลแกรม/, 'telegram'], [/\bwhatsapp\b/i, /ว[อ็]+[ตท]ส์?แอ[ปพ]/, 'whatsapp'], [/\bshopify\b/i, /ช[้็]?อปปิ?ฟาย/, 'shopify'], [/\bgrab\b(?= ?(?:food|app))/i, /แกร็บ/, 'grab'], [/\bline ?man\b/i, /ไลน์แมน/, 'lineman'], [/\bpromptpay\b/i, /พร้อมเพย์/, 'promptpay'], [/\btruemoney\b/i, /ทรูมันนี่/, 'truemoney'], [/\bpaypal\b/i, /เพย์พาล/, 'paypal'], [/\blinkedin\b/i, /ลิงก์อิน|ลิงค์อิน/, 'linkedin'],
];
const OTHER = /\b(?:outlook|notion|jira|trello|asana|dropbox|onedrive|google (?:drive|docs|sheets?|calendar)|salesforce|hubspot|zendesk|stripe|github|gitlab|airtable|zapier|mailchimp|sap|api|webhook|database|server|crm)s?\b/gi;
/** the names of the languages, in English, as the machine knows them */
const LANGUAGES = ((): Set<string> => { const of = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }), az = [...'abcdefghijklmnopqrstuvwxyz'], out = new Set<string>(); for (const a of az) for (const b of az) { const n = of.of(a + b); if (n && /^\p{L}+$/u.test(n)) out.add(n.toLowerCase()); } return out; })();
const COMMON = new Set(['i', 'ai', 'ok', 'id', 'ids', 'url', 'urls', 'faq', 'faqs', 'dotline', 'touchstone']), STARTS = /(?:^|[.!?:\n•])[\s“”"'(–-]*$/u;

/** the first thing in these words that stands nowhere in the source, as it is written; null: nothing */
export function strange(words: string, source: string): string | null {
  const t = words.normalize('NFKC'), from = source.normalize('NFKC'), src = plain(source), bare = t.replace(LIST, '$1').replace(FORM, ' '), nums = numbersIn(source);
  const n = digits(bare).find((y) => !nums.has(y)) ?? spoken(bare, true).map(String).find((y) => !nums.has(y)); if (n) return n;
  const known = new Set(src.match(/[\p{L}\p{N}]+/gu) ?? []); for (const [en, th, name] of SERVICE) { if (en.test(from) || th.test(from)) { known.add(name); continue; } const at = en.exec(t) ?? th.exec(t); if (at) return at[0]; }
  const at = [...t.matchAll(ADDRESS), ...t.matchAll(OTHER)].find((m) => !src.includes(plain(m[0]).replace(/[.,;:)]+$/, ''))); if (at) return at[0];
  return [...bare.matchAll(/(?<![A-Za-z\p{N}])[A-Z][\p{Script=Latin}\p{N}]*/gu)].find((m) => { const x = m[0].toLowerCase(), start = STARTS.test(bare.slice(0, m.index)); return !(start && !/^[A-Z]{2,}$/.test(m[0])) && !COMMON.has(x) && !LANGUAGES.has(x) && ![x, `${x}s`, x.replace(/s$/, '')].some((y) => known.has(y)); })?.[0] ?? null;
}
export const madeUp = (words: string, source: string): boolean => strange(words, source) !== null;
export const quoted = (words: unknown, source: string): boolean => { const q = plain(typeof words === 'string' ? words.trim().slice(0, 1000) : '').replace(/^[.,;:\s]+|[.,;:\s]+$/g, ''); return [...q].length >= 3 && plain(source).includes(q); };
/** the first such thing in a mended part of a step: a word to look for stands in the source as it is written */
export function invented(x: unknown, source: string, key = ''): string | null {
  if (typeof x === 'number') return x > 1 && !numbersIn(source).has(String(x)) ? String(x) : null;
  if (typeof x === 'string') return x === '' || ['rule', 'do', 'who'].includes(key) ? null : ['words', 'has', 'when', 'mark'].includes(key) ? (plain(source).includes(plain(x)) ? null : x) : strange(x, source);
  for (const [k, y] of Array.isArray(x) ? x.map((y) => [key, y] as const) : x && typeof x === 'object' ? Object.entries(x) : []) { const w = invented(y, source, k); if (w !== null) return w; }
  return null;
}
