// What the app itself says to a person beside the one list (lacks.ts): questions, reasons, choices, in the language that person wrote. Thai and English; any other language gets English. No AI, and no word of any one kind of work.
import { ownWords } from '../architect/draft.ts';

type Item = Record<string, any>;
export type Lang = 'th' | 'en';
/** words a press of a page wrote for the person (studio/live/at/store.js, studio/words.talk.js, studio/workflow/stand.js): they are no sign of a language */
const PRESSED = [/^Build a workflow from the Skill [^\n]*\.$/, /Use the checks this app has\. Keep every rule as strict as it is\.$/];
/** the last words the person wrote by themself, or null. A card that was answered counts by what was typed on it (card) */
export function personWrote(thread: unknown): string | null {
  for (const x of (Array.isArray(thread) ? [...thread] : []).reverse() as Item[]) {
    if (x.who !== 'me') continue; const own = ownWords(String(Array.isArray(x.card) ? x.card.join('\n') : x.text ?? ''));
    if (/\p{L}{2}/u.test(own) && !PRESSED.some((p) => p.test(own))) return own;
  }
  return null;
}
export const langOf = (words: string | null): Lang => (/[ก-๙]/.test(words ?? '') ? 'th' : 'en');
export const langIn = (talk: Item | null | undefined): Lang => langOf(personWrote(talk?.thread));

const cut = (x: unknown): string => String(x ?? '').slice(0, 200), pick = (lang: Lang, en: string, th: string): string => (lang === 'th' ? th : en);
/** the question where the agent gave none of its own that may stand. n: the name of the part it is about */
export const questionOf = (section: string, lang: Lang, n: string, rule = ''): string => ({
  goal: pick(lang, 'What is this project for?', 'โปรเจกต์นี้ทำไปเพื่ออะไร?'), purposes: pick(lang, `What is “${n}” for?`, `“${n}” มีไว้ทำอะไร?`), evidence: pick(lang, `What does “${n}” have to hand back?`, `“${n}” ต้องส่งอะไรกลับมา?`),
  capabilities: pick(lang, `What must the client be able to do for “${n}”?`, `AI ของคุณต้องทำอะไรได้ จึงจะทำ “${n}” ได้?`), rules: pick(lang, `How is the rule “${cut(rule)}” checked?`, `กฎ “${cut(rule)}” ตรวจอย่างไร?`), steps: pick(lang, `What does “${n}” need that the request does not say?`, `“${n}” ยังต้องรู้อะไรที่ในคำขอไม่ได้บอก?`),
  fields: pick(lang, `What is needed for the input “${n}”?`, `ช่อง “${n}” ต้องใส่อะไร?`), outputs: pick(lang, 'What comes out of this workflow, and from which step?', 'งานนี้ได้อะไรออกมา และมาจากขั้นไหน?'), cases: pick(lang, 'What goes in, and what must a right answer have?', 'ใส่อะไรเข้าไป และคำตอบที่ถูกต้องมีอะไร?'),
} as Record<string, string>)[section] ?? '';

/** a row a person must answer, in their language: what is asked, why, and the choices where there are any */
export function askOf(r: Item, lang: Lang, x: { name: string; asked: boolean; members: { id: number; name: string }[]; approve: string | null }): Item {
  const n = x.name || pick(lang, 'this workflow', 'งานนี้'), w = r.words ? { sort: r.words.kind === 'skill' ? 'Skill' : pick(lang, 'note', 'โน้ต'), name: r.wordName } : null, later = (effect: string) => ({ value: 'later', label: pick(lang, 'Decide later', 'ไว้ทีหลัง'), effect });
  if (r.kind === 'decide') return { why: r.why || pick(lang, 'The request does not say it, and the work goes differently for each answer.', 'คำขอไม่ได้บอกไว้ และแต่ละคำตอบทำให้งานออกมาไม่เหมือนกัน') };
  if (w) return { text: pick(lang, `“${n}” waits for your approval of the ${w.sort} “${w.name}”.`, `“${n}” รอให้คุณอนุมัติ${w.sort} “${w.name}”`), why: pick(lang, `The step follows this ${w.sort}, and nobody has approved its words yet.`, `ขั้นนี้ต้องทำตาม${w.sort}นี้ และยังไม่มีใครอนุมัติข้อความในนั้น`), content: r.content,
    choices: x.approve ? [{ value: x.approve, label: pick(lang, 'Approve these words', 'อนุมัติข้อความนี้'), effect: pick(lang, 'The step follows them from now on.', 'ขั้นนี้จะทำตามข้อความนี้ตั้งแต่ตอนนี้') }, later(pick(lang, 'It stays a draft and the workflow is not finished.', 'ยังเป็นร่าง และงานนี้ยังไม่เสร็จ'))] : [] };
  if (r.kind === 'noApprover') return { text: pick(lang, `Who approves at “${n}”?`, `ใครเป็นคนอนุมัติที่ “${n}”?`), why: pick(lang, 'The work stops at this step until a person says yes, and nobody is named.', 'งานหยุดที่ขั้นนี้จนกว่าจะมีคนอนุมัติ และยังไม่ได้ระบุว่าเป็นใคร'), advice: x.members.length ? null : 'me', // nobody else is in the project
    choices: [{ value: 'me', label: pick(lang, 'Me', 'ฉันเอง'), effect: pick(lang, 'You are asked each time the work gets here.', 'คุณจะเป็นคนตัดสินทุกครั้งที่งานมาถึงขั้นนี้') }, ...x.members.slice(0, 2).map((m) => ({ value: `u${m.id}`, label: m.name, effect: pick(lang, `${m.name} is asked each time the work gets here.`, `${m.name} จะเป็นคนตัดสินทุกครั้งที่งานมาถึงขั้นนี้`) })), later(pick(lang, 'The workflow stays unfinished until somebody is named.', 'งานนี้ยังไม่เสร็จจนกว่าจะระบุคน'))] };
  if (r.kind === 'toWrite') return { text: pick(lang, r.text, `Architect บอกว่าต้องเขียนโน้ต “${r.name}”`), why: pick(lang, `The request points to this knowledge and does not give it: ${r.wants} What you write here becomes the note.`, `คำขออ้างถึงความรู้นี้แต่ไม่ได้ให้มา: ${r.wants} สิ่งที่คุณเขียนตรงนี้จะกลายเป็นโน้ต`) };
  if (x.asked) return { why: r.why || pick(lang, 'The request and the project do not say it, and nobody makes it up for you.', 'คำขอและโปรเจกต์ไม่ได้บอกไว้ และเราไม่เดาแทนคุณ') };
  return { ...(lang === 'th' ? { text: `“${n}” ยังขาดสิ่งที่คุณต้องตัดสิน (${r.text})` } : {}), why: r.why || pick(lang, 'Only a person of this project can settle it.', 'เรื่องนี้ต้องให้คนในโปรเจกต์ตัดสิน') };
}

/** why a row the agent could mend stands there still, once its rounds are over */
export const TRIED = {
  dropped: (l: Lang) => pick(l, 'The agent tried, and what it gave could not be taken, so it is not asked for the same again.', 'เอเจนต์ลองแล้ว แต่สิ่งที่ให้มาใช้ไม่ได้ จึงไม่ถามซ้ำเรื่องเดิม'), same: (l: Lang) => pick(l, 'The agent gave its answer, and this still stands unchanged.', 'เอเจนต์ตอบแล้ว แต่เรื่องนี้ยังเหมือนเดิม'),
  nothing: (l: Lang) => pick(l, 'The agent was asked and had nothing for this.', 'ถามเอเจนต์แล้ว แต่ไม่มีคำตอบสำหรับเรื่องนี้'), yours: (l: Lang) => pick(l, 'This part was there before, so the agent may not change it by itself.', 'ส่วนนี้มีอยู่ก่อนแล้ว เอเจนต์จึงแก้เองไม่ได้'),
  place: (l: Lang) => pick(l, 'The agent has no way to fill this in by itself.', 'เอเจนต์ไม่มีทางเติมส่วนนี้เองได้'), late: (l: Lang) => pick(l, 'It came up in the last round, and there is no further one.', 'เรื่องนี้โผล่มาในรอบสุดท้าย และไม่มีรอบต่อไปแล้ว'), failed: (l: Lang) => pick(l, 'The question to the agent failed, so nothing could fill this yet.', 'ถามเอเจนต์ไม่สำเร็จ จึงยังไม่มีอะไรมาเติมส่วนนี้'),
};
/** the words of a card that was answered: what stands in the talk, and what the agent is asked with */
export const cardWords = (lang: Lang, rows: { text: string; value: string }[]): string => [pick(lang, 'My answers to the questions:', 'คำตอบของฉันต่อคำถามทั้งหมด:'), ...rows.map((r) => `- ${r.text} → ${r.value}`)].join('\n');
export const settledWords = (lang: Lang): string => pick(lang, 'Your answers are in the workflow. No AI was needed for them.', 'ใส่คำตอบของคุณในงานแล้ว โดยไม่ต้องถาม AI');
export const REFUSED = {
  answers_invalid: ['An answer to the questions gives the revision it was read on and one value for each question.', 'คำตอบต้องบอกฉบับที่อ่าน และค่าหนึ่งค่าต่อหนึ่งคำถาม'], answers_stale: ['The workflow changed since these questions were shown, so nothing was changed. Look at them again.', 'งานเปลี่ยนไปหลังจากที่แสดงคำถามเหล่านี้ จึงยังไม่ได้แก้อะไร ดูคำถามอีกครั้งก่อน'],
  answer_unknown: ['One of these answers belongs to no question that is open now. Nothing was changed.', 'มีคำตอบที่ไม่ตรงกับคำถามที่เปิดอยู่ตอนนี้ ยังไม่ได้แก้อะไร'], answer_missing: ['Some questions have no answer yet. Nothing was changed.', 'ยังมีคำถามที่ไม่ได้ตอบ ยังไม่ได้แก้อะไร'],
  answer_empty: ['An answer is empty or too long. Nothing was changed.', 'มีคำตอบที่ว่างหรือยาวเกินไป ยังไม่ได้แก้อะไร'], answer_choice: ['This question is answered by one of its choices only. Nothing was changed.', 'คำถามนี้ต้องเลือกจากตัวเลือกที่มี ยังไม่ได้แก้อะไร'], answer_short: ['What the project is for needs at least 10 characters. Nothing was changed.', 'บอกว่าโปรเจกต์ทำไปเพื่ออะไรอย่างน้อย 10 ตัวอักษร ยังไม่ได้แก้อะไร'],
  answer_owner: ['Only the owner of the project can approve or write what its steps follow. Nothing was changed.', 'เฉพาะเจ้าของโปรเจกต์เท่านั้นที่อนุมัติหรือเขียนสิ่งที่ขั้นต่าง ๆ ต้องทำตามได้ ยังไม่ได้แก้อะไร'],
} as const;
export const refusedWords = (code: keyof typeof REFUSED, lang: Lang): string => REFUSED[code][lang === 'th' ? 1 : 0];
/** why a proof stands as it does (proof.ts) */
export const PROVED = {
  none: ['Nothing came for it.', 'ไม่มีอะไรส่งมาสำหรับข้อนี้'], came: ['It came in the form that was asked for.', 'ส่งมาตรงแบบที่ขอ'], form: ['What came is not of the kind that was asked for.', 'สิ่งที่ส่งมาไม่ใช่ชนิดที่ขอ'], holds: ['dotline checked it on what came.', 'dotline ตรวจจากสิ่งที่ส่งมาแล้ว'], breaks: ['dotline checked it, and what came does not hold to it.', 'dotline ตรวจแล้ว สิ่งที่ส่งมาไม่เป็นไปตามข้อนี้'],
  away: ['The file stays on the other machine: dotline knows what it is said to be and has not seen it.', 'ไฟล์อยู่ที่เครื่องอื่น dotline รู้แค่ว่าบอกว่าเป็นอะไร แต่ไม่ได้เห็นไฟล์'], word: ['Only the word of the AI that did the work came, and nobody checked it.', 'มีแต่คำบอกของ AI ที่ทำงาน และยังไม่มีใครตรวจ'], admits: ['The AI that did the work says itself that it does not hold.', 'AI ที่ทำงานบอกเองว่าไม่เป็นไปตามข้อนี้'],
  blind: ['It needs something dotline does not have here, so nobody checked it.', 'ต้องใช้ข้อมูลที่ dotline ไม่มีตรงนี้ จึงยังไม่มีใครตรวจ'], person: ['A person looked at it and says that it holds.', 'มีคนดูแล้วและบอกว่าเป็นไปตามข้อนี้'],
} as const;
export const provedWords = (key: keyof typeof PROVED, lang: Lang): string => PROVED[key][lang === 'th' ? 1 : 0];
