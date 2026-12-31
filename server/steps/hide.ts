// What a step says it hides (hide: ['name', 'phone', a field of the form]) is taken out of the text before an AI reads it. By code, so it is the same every time.
// It rather takes a word too many than leaves a name in: the person who reads the answer still has the message as it came.
import { ADDRESS_MASK, maskPersonalInfo, PHONE_MASK } from '../pii.ts';

export const HIDES = { name: 'ชื่อคน', phone: 'เบอร์โทร', email: 'อีเมล', idcard: 'เลขบัตรประชาชน', address: 'ที่อยู่' } as const;
export type Hide = keyof typeof HIDES;
const SAID: Record<Hide, string> = { name: '[name hidden]', phone: '[phone hidden]', email: '[email hidden]', idcard: '[id hidden]', address: '[address hidden]' };

const THAI = '[\\u0E01-\\u0E3A\\u0E40-\\u0E4E]', WORD = `(?:${THAI}{2,24}|[A-Z][a-zA-Z'-]{1,24})`;
// words that follow "ชื่อ" or "คุณ" and are no name
const NOT_NAMES = '(?:ภาพ|หมอ|ลูกค้า|แม่|พ่อ|พี่|น้อง|สมบัติ|ค่า|ยา|สาขา|ร้าน|สินค้า|อะไร|บริษัท|รุ่น|ยี่ห้อ|ผู้|เจ้าหน้าที่|ทันตแพทย์|ช่าง|ครับ|ค่ะ|คะ|ว่า|จริง|เล่น|ด้วย)';
const TITLE = new RegExp(`((?<!ขอบ|ขอบพระ)(?:เด็กชาย|เด็กหญิง|นางสาว|น\\.ส\\.|นาย|นาง|ด\\.ช\\.|ด\\.ญ\\.|คุณ|ชื่อ(?:เล่น)?|ผม\\s?ชื่อ|ดิฉัน\\s?ชื่อ|Mr\\.?|Mrs\\.?|Ms\\.?|Miss|Dr\\.?|K(?:hun|\\.)|(?:[Mm]y name is|I am|I'm|[Tt]his is))\\s?)(?!${NOT_NAMES})(${WORD}(?:\\s(?!${NOT_NAMES}|โทร|เบอร์|ขอ|จะ|อยาก|มี|ได้|นัด|เลื่อน|ปวด)${WORD})?)`, 'gu');

// a name nobody put a title before: two short words that sign a message (all of its last line, or after "จาก" or "ลงชื่อ"), or that stand right before a telephone number. Anywhere else two words may be
// the very thing that is asked ("ปวดฟัน เหงือกบวม"), and taking that out is worse than leaving a name in: the page of the step says that some names are missed
const PLAIN = '(?:ขอ|ได้|มี|ไม่|อยาก|จะ|ส่ง|สวัสดี|รบกวน|สนใจ|สั่ง|รับ|ช่วย|ยัง|ตอบ|ด่วน|แจกัน|โคมไฟ|หมอน|ของ|เมื่อ|วัน|ราคา|แล้ว|มาก|ครับ|ค่ะ|คะ|นะ|เรียน|ถึง|ทีมงาน|แอดมิน|โทร|เบอร์|ติดต่อ)', FULL = `(?!${NOT_NAMES}|${PLAIN})${THAI}{2,14}\\s(?!${NOT_NAMES}|${PLAIN})${THAI}{2,18}?`, POLITE = '(?=\\s*(?:ค่ะ|คะ|ครับ|นะคะ|นะครับ|จ้า)?\\s*$)';
const SIGNED = new RegExp(`(\\n\\s*|(?:^|\\s)(?:จาก|ลงชื่อ)\\s?)${FULL}${POLITE}`, 'gu'), CALLED = new RegExp(`(^|\\s)${FULL}(?=\\s*(?:โทร|เบอร์|tel|\\[phone hidden\\]|(?:\\+66|0)\\d))`, 'giu');

const arabic = (text: string): string => text.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));
const TAKES: Record<Hide, (text: string) => string> = {
  name: (t) => t.replace(TITLE, (_, front: string) => `${front}${SAID.name}`).replace(SIGNED, (_, front: string) => `${front}${SAID.name}`).replace(CALLED, (_, front: string) => `${front}${SAID.name}`),
  phone: (t) => arabic(t).replaceAll(PHONE_MASK, SAID.phone).replace(/(?:\+66|\b0)(?:[\s-]?\d){8,9}\b/g, SAID.phone),
  email: (t) => t.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, SAID.email),
  idcard: (t) => arabic(t).replace(/\b\d(?:[\s-]?\d){12}\b/g, SAID.idcard),
  address: (t) => maskPersonalInfo(t).text.replaceAll(ADDRESS_MASK, SAID.address),
};
export const isHide = (x: string): x is Hide => Object.hasOwn(HIDES, x);
/** long numbers first: a phone inside an ID number is no phone */
export const hideIn = (text: string, what: string[]): string => (['idcard', 'email', 'phone', 'address', 'name'] as Hide[]).filter((k) => what.includes(k)).reduce((t, k) => TAKES[k](t), text);
/** the fields of a form as the AI may read them: one that is named itself is left out whole */
export const hideFields = (input: Record<string, string>, what: string[]): Record<string, string> => Object.fromEntries(Object.entries(input).map(([id, v]) => [id, what.includes(id) ? '[hidden]' : hideIn(v, what)]));
