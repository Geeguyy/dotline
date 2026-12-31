// What plain rules can take from a brief, for the stand-in Architect (standIn.ts): what an employee fills in (after กรอก, ใส่, วาง …), the words that are forbidden (after ห้าม), and who reads before it is used
// (before อ่านก่อน). It goes by the words alone. What it saw and could not place is said in words (missed), so that nobody takes the draft for more than it is.

export type Reader = { who: 'sender' | 'nobody' } | { who: 'department'; name: string };
export type BriefRead = { fields: { name: string; kind: 'text' | 'long' | 'number' }[]; banned: string[]; acts: string[]; reader: Reader; gives: string | null; missed: string[] };

const cutAt = (text: string, end: RegExp): string => { const at = text.search(end); return at < 0 ? text : text.slice(0, at); };
const clean = (x: string): string => x.replace(/^[\s"“”'·,、-]+|[\s"“”'·,、.]+$/g, '').trim();

// ---------- what is filled in ----------
// a new clause ends the list: what is wanted, what is done with it, what is forbidden
const NEXT = /(?:^|\s|,)(?:แล้ว|อยาก|ต้องการ|ให้|ห้าม|เพื่อ|โดย|จากนั้น|ระบบ|AI|เอไอ|แอป|ต้อง|จะได้|จะ(?=ให้)|ถ้า|หาก|ร่าง|สรุป|ตอบ)|[\n.;]/i;
const FILLS = /(?<!ไม่ต้อง|ห้าม|อย่า)(?:กรอก|ใส่(?!ใจ)|ระบุ|พิมพ์|วาง(?!ขั้น|แผน)|แปะ|เล่าว่า|บอกว่า(?=ของ))/;
const VAGUE = /^(?:ข้อมูล|ฟอร์ม|แบบฟอร์ม|รายละเอียด|เข้ามา|มา|ให้ครบ|ด้วย|เพิ่ม|เอง|ลงไป)?$/;
const LONG = /เล่า|อธิบาย|รายละเอียด|ข้อความ|รีวิว|บันทึก|อาการ|ปัญหา|เรื่อง|คำถาม|ยังไง|อย่างไร|เหตุผล|เนื้อหา|หมายเหตุ/, NUMBER = /^(?:จำนวน|ราคา|อายุ|น้ำหนัก|งบ|ยอด)/;
function fieldsIn(text: string): BriefRead['fields'] {
  const out: BriefRead['fields'] = [];
  let rest = text;
  for (let m = FILLS.exec(rest); m; m = FILLS.exec(rest)) {
    const told = m[0] === 'เล่าว่า' || m[0] === 'บอกว่า', after = rest.slice(m.index + m[0].length), run = cutAt(after, NEXT);
    // a space, a comma or และ stands between two of them
    for (const part of run.split(/\s*[,、/]\s*|\s+/).flatMap((p) => p.split(/^(?:และ|กับ|พร้อม(?:กับ|ทั้ง)?|แล้วก็)/)).map(clean)) {
      const tells = told || /^(?:เล่าว่า|เล่า|อธิบายว่า|อธิบาย|บอกว่า)/.test(part), name = clean(part.replace(/^(?:เล่าว่า|เล่า|อธิบายว่า|อธิบาย|บอกว่า|กรอก|ใส่|ระบุ|พิมพ์|วาง)/, '').replace(/(?:เข้ามา|ลงไป|มาให้|หนึ่งข้อความ|ทีละข้อความ|หนึ่งเรื่อง|ด้วย|เข้าไป)$/, ''));
      if (VAGUE.test(name) || /^(?:แนบ|อัปโหลด|ถ่าย)/.test(name) || name.length > 60 || out.some((f) => f.name === name)) continue;
      out.push({ name, kind: tells || LONG.test(name) ? 'long' : NUMBER.test(name) ? 'number' : 'text' });
    }
    rest = after.slice(run.length);
  }
  return out.slice(0, 12);
}

// ---------- what is forbidden ----------
const STOP = /\s(?:ให้|และ(?!ห้าม)(?=คน|ให้|ต้อง|หัวหน้า|แผนก|ฝ่าย|ยาว)|แล้ว|อยาก|ต้อง|โดย|คน|หัวหน้า|แผนก|ฝ่าย|ทีม|ไม่ต้อง|ถ้า|หาก|ยาว|ไม่เกิน|บอก|ส่ง|ก่อน|สุภาพ|ตอบ|ใช้|จาก|ห้าม)|[\n.;]/;
/** banned: words that may not stand in an answer, which code can look for · acts: something that may not be done, which takes somebody who reads */
function forbiddenIn(text: string): { banned: string[]; acts: string[] } {
  const banned: string[] = [], acts: string[] = [], add = (to: string[], x: string) => { const w = clean(x).slice(0, 60); if (w && !to.includes(w)) to.push(w); };
  for (const m of text.matchAll(/ห้าม(?!ลืม)(?:มี|ไม่ให้มี)?(พูด|ใช้|เขียน|บอก|ตอบ|พิมพ์|ใส่)?(?:ถึง)?(คำว่า|คำพูด|คำ|ว่า)?/g)) {
    const after = text.slice(m.index + m[0].length), quoted = /^\s*(?:["“'][^"”'\n]+["”']\s*(?:,|และ|หรือ|กับ)?\s*)+/.exec(after);
    if (quoted) { for (const q of quoted[0].matchAll(/["“']([^"”'\n]+)["”']/g)) add(banned, q[1]); continue; }
    const words = cutAt(after, STOP);
    if (m[2] || (m[1] === 'พูด' && /^\s/.test(after))) for (const w of words.split(/\s*[,、/]\s*|\s+(?:และ|หรือ|กับ)\s*|\s{1,}(?=\S)/)) add(banned, w.replace(/^(?:และ|หรือ)/, ''));
    else if (clean(words)) add(acts, `ห้าม${m[1] ?? ''}${words}`);
  }
  return { banned, acts };
}

// ---------- who reads ----------
const SELF = /^(?:(?:คน|ผู้|พนักงาน)(?:ที่)?(?:ส่ง|ถาม|ใช้|กรอก|ขอ|วาง|ทำ)\S*|พนักงาน|คน|ตัวเอง|เอง|ฉัน|ผม|เรา|ผู้ใช้)$/, HEAD = /^(?:หัวหน้า|ผู้จัดการ|ผจก\.?|ผู้ดูแล)/;
function readerIn(text: string, departments: string[]): { reader: Reader; missed: string[] } {
  if (/ไม่ต้อง(?:มีคน|ให้ใคร|ให้คน|มีใคร)?(?:อ่าน|ตรวจ)/.test(text)) return { reader: { who: 'nobody' }, missed: [] };
  const m = [...text.matchAll(/([^\s,]{1,60}?)(?:ต้อง|เป็นคน|เป็นผู้|ช่วย)*(?:อ่าน|ตรวจ|อนุมัติ|ดู)[^\s,]{0,12}?ก่อน/g)].at(-1);
  if (!m) return { reader: { who: 'sender' }, missed: [] };
  const who = clean(m[1].replace(/^.*ให้/, '').replace(/^(?:และ|แล้ว|โดย|จากนั้น|ต้อง|มี)+/, ''));
  if (!who || SELF.test(who)) return { reader: { who: 'sender' }, missed: [] };
  const bare = who.replace(HEAD, '').replace(/^(?:แผนก|ฝ่าย|ทีม|พนักงาน|คน)/, '').replace(/^(?:แผนก|ฝ่าย|ทีม)/, ''), found = bare.length < 2 ? undefined : departments.find((d) => d === bare) ?? departments.find((d) => d.split('และ').some((p) => p.includes(bare) || bare.includes(p)));
  if (!found) return { reader: { who: 'sender' }, missed: [`คนอ่าน "${who}": ไม่มีแผนกชื่อนี้ ตอนนี้คนที่ส่งงานเป็นคนอ่าน เลือกได้ที่ขั้นที่คนอ่าน`] };
  return { reader: { who: 'department', name: found }, missed: HEAD.test(who) ? [`"${who}" คือคนไหน: ตอนนี้ทุกคนในแผนก${found}อ่านได้ ถ้าต้องเป็นคนเดียว เลือกชื่อที่ขั้นที่คนอ่าน`] : [] };
}

/** brief: the maker's own words · answers: what they said to the questions before, question by question */
export function readBrief(brief: string, answers: { q: string; a: string }[], departments: string[]): BriefRead {
  // an answer to "what do they fill in" is the list itself, and so on: the words that would lead to it stand in the question
  const lead = (q: string, a: string) => (/ใส่อะไร|กรอกอะไร/.test(q) && !FILLS.test(a) ? `กรอก${a}` : /ใครต้องอ่าน|ใครอ่าน/.test(q) && !/อ่าน/.test(a) ? `ให้${a.trim()}อ่านก่อน` : a), all = [brief, ...answers.map((x) => lead(x.q, x.a))].join('\n');
  const { reader, missed } = readerIn(all, departments), { banned, acts } = forbiddenIn(all), gives = /(?:อยากได้|ต้องการ(?!ให้)|จะได้|ร่าง(?=ใบ|จดหมาย|หนังสือ|ประกาศ))\s*([^\s,]{3,60}?)(?=ที่|ซึ่ง|แบบ|ไม่เกิน|\s|,|$)/.exec(all)?.[1] ?? null;
  const said = (re: RegExp, words: (found: string) => string) => [...new Set([...all.matchAll(re)].map((m) => clean(m[0]).slice(0, 80)))].map(words);
  return { fields: fieldsIn(all), banned, acts, reader, gives, missed: [...missed,
    ...acts.map((a) => `"${a}": โค้ดหาได้แต่คำ เรื่องนี้ใส่เป็นข้อที่ให้ AI อ่านตรวจ ซึ่งตัวแทนตัดสินเองไม่ได้`),
    ...said(/(?:แนบ|อัปโหลด|ถ่าย)[^\s,]*/g, (x) => `"${x}": ช่องแบบไฟล์ เพิ่มเองที่ แอปและฟอร์ม`),
    ...said(/ไม่เกิน\s*[\d,]+\s*(?!ตัวอักษร)(?:คำ|บรรทัด|ประโยค|ย่อหน้า|หน้า|ข้อ)/g, (x) => `"${x}": อยู่ในคำสั่งของ AI เท่านั้น โค้ดนับให้ได้แต่ตัวอักษร`),
    ...said(/(?:ให้|ต้อง)?เลือก[^\n,]{2,60}?หรือ[^\s,]*/g, (x) => `"${x}": ยังไม่ได้ทำเป็นช่องตัวเลือก`),
    ...said(/(?:ถ้า|หาก)(?!โน้ตไม่มี)[^\n]{4,80}?(?=\s(?:และ|แล้ว|ห้าม|คน)|\n|$)/g, (x) => (/ไม่ได้บอก/.test(x) && /ถามกลับ/.test(x) ? '' : `"${x}": อยู่ในคำสั่งของ AI เท่านั้น ยังไม่มีขั้นที่ทำแยก`))].filter(Boolean) };
}
