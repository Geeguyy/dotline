// Hides customers' phone numbers and addresses before a message is stored, shown or sent to an AI. The server asks for it through pii.ts.
// An answer never needs them, so the raw text is not kept at all; and so only they are hidden: what the customer asks, and the number of an order, a receipt, a parcel or an account, stays.
export const PHONE_MASK = '[เบอร์โทรถูกปิด]', ADDRESS_MASK = '[ที่อยู่ถูกปิด]';

const THING = '(?:คำสั่งซื้อ|ใบสั่งซื้อ|ออเดอร์|ออร์เดอร์|order|ใบเสร็จ(?:รับเงิน)?|ใบกำกับ(?:ภาษี)?|พัสดุ|บัญชี|บิล|ใบเคลม|สมาชิก|ติดตาม)', NO = '(?:เลขที่|หมายเลข|เลข)';
// a number that is said to be of such a thing: it is no phone number and begins no address
const NUMBERED = `(?:${THING}\\s*${NO}|${NO}\\s*${THING})\\s*(?:คือ|[:：#])?\\s*`;
// Thai mobile and landline numbers, with spaces or dashes, or +66 instead of the leading 0
const PHONE = new RegExp(`(${NUMBERED}[A-Za-z]{0,3}\\d[\\d-]*)|(?:\\+66|\\b0)(?:[\\s-]?\\d){8,9}\\b`, 'giu');

const PLACE = '(?:หมู่|ม\\.|ซอย|ซ\\.|ถนน|ถ\\.|แขวง|ตำบล|ต\\.|เขต|อำเภอ|อ\\.|จังหวัด|จ\\.)';
// an address starts at "บ้านเลขที่", at a house number after "ที่อยู่", or at one (12, 99/12) with a word of an address soon after it
const STARTS = [/บ้านเลขที่/gu, /(?<=(?:อยู่|ส่ง(?:ไป|มา)?ที่|ไปที่|มาที่)\s*[:：]?\s*)เลขที่\s*\d{1,4}(?:\/\d{1,4})?(?![\d/-])/gu, new RegExp(`(?:เลขที่\\s*\\d{1,4}(?:\\/\\d{1,4})?|\\b\\d{1,4}\\/\\d{1,4})(?![\\d/-])(?=.{0,30}${PLACE})`, 'gu')];
// "คำสั่งซื้อเลขที่", "ออเดอร์ของผมเลขที่", "ใบเสร็จ 12/345": the number after these words is not of a house, unless they speak of where it goes
const OF_THING = new RegExp(`${THING}(?:(?!ที่|บ้าน|ส่ง|อยู่)[^\\d\\n]){0,15}$`, 'iu');
// it ends after its postcode, before the next thing with a number, before a new request, or at the end of the line
const POSTCODE = /\b\d{5}\b/u, NEXT_THING = new RegExp(`${NO}?\\s*${THING}[^\\d\\n]{0,15}\\d`, 'iu'), REQUEST = /\s(?=(?:ขอ(?!น)|อยาก|ช่วย|รบกวน|ต้องการ|ยังไม่|ได้รับ|สั่งของ))/u;

function addressIn(text) {
  const at = STARTS.flatMap((re) => [...text.matchAll(re)]).map((m) => m.index).filter((i) => !OF_THING.test(text.slice(Math.max(0, i - 40), i))).sort((a, b) => a - b)[0];
  if (at === undefined) return null;
  const line = text.slice(at).split('\n')[0], ends = [NEXT_THING, REQUEST].map((re) => re.exec(line)?.index).filter((i) => i > 0), most = Math.min(line.length, ...ends), code = POSTCODE.exec(line.slice(0, most));
  return { at, end: at + (code ? code.index + code[0].length : line.slice(0, most).trimEnd().length) };
}

/** → { text, count }: what may be kept, and how many places were hidden */
export function mask(text) {
  let count = 0, out = text.replace(PHONE, (all, numbered) => { if (numbered) return all; count += 1; return PHONE_MASK; });
  for (let guard = 0; guard < 20; guard += 1) {
    const found = addressIn(out);
    if (!found) break;
    out = out.slice(0, found.at) + ADDRESS_MASK + out.slice(found.end);
    count += 1;
  }
  return { text: out, count };
}
