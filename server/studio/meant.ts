// What was meant, around the one call to the Architect: what the app tells it of this talk (TALK, in <now>), what the app does not let through although it was proposed (holdOf), and the note an answer offers
// to keep (noteIn). It is all of the app: the agent and its harness stay as they are. No sentence of a person is looked for here; what is read is the draft before and after.
import type { Draft } from '../architect/change.ts';

type Item = Record<string, any>;
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
export const KINDS = ['decision', 'constraint', 'lesson', 'note'] as const;

/** said as what the app does, because it is read by code and no order of a person */
const TELLS = [
  'WHAT THIS TALK TAKES (this part is of the app, not of the project):',
  '- A message is a talk unless it wants this workflow itself to be different. A question, a doubt, small talk, or a wish to be asked, quizzed or given choices is a talk: it is answered in words ("answer") and brings no operation. "It" and "that" are what the last messages were about.',
  '- A question that is put to the person, a quiz as well, stands in the words of the answer, the question last with its choices in brackets: Which one? (first / second / third). The app shows the choices as buttons. It is never made into an input or a step. When the last message picked a choice of yours, the answer says what comes of it.',
  '- The app shows 2 to 4 short sentences in the language of the person, with one question at most, and at the end the one next step that helps most.',
  '- What cannot be done is said first, with the reason that stands here, and then the nearest way that works. Another kind of file, another result, or a tool that nobody has made is a different requirement and no mend: the app takes it only after the person was asked and said yes.',
];
const CHANGES = [
  '- A change is all of what was asked and nothing beside it. A rule for what a step writes is changed in the orders of that step, in the check that holds it and in the test cases that test it, in one proposal. The app keeps no note or Skill for such a rule, and no step has to wait for one.',
  '- When a step, an input or an output is taken away, each step, output and test case that reads it is mended in the same proposal. The app refuses a proposal that leaves one of them without what it reads.',
];
const KEEPS = [
  '- Keeping something in Brain ("remember this", "save this rule") is no change of the workflow. The answer says in one sentence what would be kept, and ends with this block, which the app shows as a card that the person saves, edits or cancels. Nothing is kept before that, so never say that it was:',
  '<remember>\ntitle: a short title\nkind: decision | constraint | lesson | note\nrenews: the exact name of the note that stands here and says the same or the opposite, or nothing\nthe words to keep, short and complete by themselves; when a note is renewed, the whole note as it is to be\n</remember>',
  '- Without being asked, the block may end an answer only when the person has just settled a decision, a rule or a lesson that will hold for later work. Never for what was declined, guessed or not verified, and not twice for the same thing.',
];
export const TALK = [...TELLS, ...CHANGES, ...KEEPS].join('\n');
/** the same for a question that can change nothing (ask.ts) */
export const TALK_ASK = [...TELLS, ...KEEPS].join('\n');

// ---------- a note an answer offers ----------
export type Offered = { name: string; kind: string; text: string; renews: string };
const BLOCK = /<remember>([\s\S]*?)(?:<\/remember>|$)/i;
/** the words of an answer without the block, and the note it offers. A block that is not whole offers nothing, and is never shown as words */
export function noteIn(answer: string): { text: string; note: Offered | null } {
  const m = BLOCK.exec(answer); if (!m) return { text: answer, note: null };
  const text = answer.replace(BLOCK, '').replace(/```\w*\s*```/g, '').trim(), head: Record<string, string> = {}, lines = m[1].trim().split('\n');
  while (lines.length) { const h = /^\s*(title|kind|renews)\s*:\s*(.*)$/i.exec(lines[0]); if (!h) break; head[h[1].toLowerCase()] = h[2].trim(); lines.shift(); }
  const name = [...(head.title ?? '').replace(/[/\\]/g, ' ').replace(/^\.+/, '').replace(/\s+/g, ' ').trim()].slice(0, 60).join('').trim(), body = lines.join('\n').trim().slice(0, 4000), kind = (head.kind ?? '').toLowerCase();
  return { text, note: name && body ? { name, kind: (KINDS as readonly string[]).includes(kind) ? kind : 'note', text: body, renews: /^(?:nothing|none|-|no)?$/i.test(head.renews ?? '') ? '' : head.renews } : null };
}

// ---------- a proposal that would put something else in the place of what was asked ----------
const NAMED: Record<string, RegExp> = { image: /image|photo|picture|jpe?g|png|webp|ภาพ|รูป/i, video: /video|clip|mp4|mov\b|วิดีโอ|คลิป/i, sound: /sound|audio|voice|mp3|wav|เสียง/i, table: /table|csv|sheet|excel|xlsx?|ตาราง/i, text: /text|paste|type|ข้อความ|พิมพ์|วาง/i };
const WORD: Record<string, [string, string]> = { image: ['an image', 'ภาพ'], video: ['a video', 'วิดีโอ'], sound: ['a sound file', 'ไฟล์เสียง'], table: ['a table', 'ตาราง'], text: ['text', 'ข้อความ'] };
/** a kind of file by the ending people call it by, when the app itself has no name for it */
const ENDING = /\b(pdf|docx?|pptx?|odt|rtf|zip|html?|epub|eml|msg|dwg|psd|ai|heic|tiff?)\b/i;
const kindOf = (f: Item | undefined): string => (!f ? '' : f.kind === 'file' ? String(f.accept ?? '') : 'text');
/** what a file input takes as it stands: the kind the app knows, else the one its own words or its test cases name. null: it says none */
export function takes(f: Item, d: Draft): string | null {
  if (f.accept) return String(f.accept);
  const at = [f.name, f.help, ...d.cases.map((c) => c.input?.[f.id] ?? c.given)].map((x) => ENDING.exec(String(x ?? ''))?.[1]).find(Boolean); return at ? at.toUpperCase() : null;
}
const waits = (s: Item): boolean => String(s.tool ?? '').startsWith('wanted:');
export type Held = { say: string; question: string; yes: string; why: string };
/** why a proposal is not shown yet: it takes another kind of file than before, or leaves a step that ran leaning on a tool nobody has made, and the person said neither. They are asked, and their yes lets the next one through.
 *  agreed: the yes that was offered before (Held.yes), when the last word of the agent was such a question */
export function holdOf(before: Draft, c: { ops: unknown[]; draft: Draft; cannot: Item[] }, words: string, agreed: string | null): Held | null {
  if (agreed && words.trim().toLowerCase().startsWith(agreed.toLowerCase())) return null;
  // the only thing it adds is an input that is itself a question with choices, and nobody spoke of an input: the question was meant for the person who writes, so it is put to them here
  const [one, ...rest] = list(c.ops), f = one?.op === 'add-field' && !rest.length ? one.field : null, options = list(f?.options).map(String).filter(Boolean);
  if (f && options.length > 1 && /[?？]\s*$/.test(String(f.name)) && !/\b(?:inputs?|fields?|forms?|steps?|workflow)\b|ช่อง|ฟอร์ม|ขั้น|อินพุต|เวิร์กโฟลว์/i.test(words)) return { say: '', question: `${f.name} (${options.map((x) => x.replace(/[()[\]]/g, '')).join(' / ')})`, yes: '', why: 'an input that is a question to the person who writes' };
  const after = c.draft, thai = /[ก-๙]/.test(words), t = (en: string, th: string): string => (thai ? th : en), new1 = after.fields.filter((f) => !before.fields.some((x) => x.id === f.id));
  const swap = before.fields.filter((f) => f.kind === 'file').flatMap((f) => {
    const had = takes(f, before), to = after.fields.find((x) => x.id === f.id) ?? new1[0]; if (!had || !to) return []; const now = kindOf(to);
    return now && now.toLowerCase() !== had.toLowerCase() && !NAMED[now]?.test(words) ? [{ name: String(f.name), had, now }] : [];
  })[0];
  const ran = before.steps.filter((s) => { const x = after.steps.find((y) => y.id === s.id); return !waits(s) && (!x || waits(x)); }), wanted = ran.length && !/\btools?\b|เครื่องมือ/i.test(words) ? after.steps.filter((s) => waits(s) && !before.steps.some((x) => x.tool === s.tool)) : [];
  if (!swap && !wanted.length) return null;
  const names = wanted.map((s) => `“${s.wanted?.name ?? s.name}”`).join(', '), why = String(list(c.cannot)[0]?.why ?? '').trim(), had = swap ? WORD[swap.had]?.[thai ? 1 : 0] ?? swap.had : '', now = swap ? WORD[swap.now]?.[thai ? 1 : 0] ?? swap.now : '';
  const say = [why ? (/[.!?ฯ]$/.test(why) || thai ? why : `${why}.`) : swap ? t(`“${swap.name}” is made for ${had}, and there is no way here to read that yet.`, `ช่อง “${swap.name}” ตั้งไว้รับ ${had} และที่นี่ยังไม่มีทางอ่านไฟล์ชนิดนี้`) : t(`No tool that is here can do what “${ran[0].name}” would need.`, `ที่นี่ยังไม่มีเครื่องมือที่ทำสิ่งที่ขั้น “${ran[0].name}” ต้องใช้ได้`),
    names ? t(`It would also need ${wanted.length > 1 ? 'tools' : 'a tool'} that nobody has made: ${names}. Until then the workflow cannot run.`, `และยังต้องรอเครื่องมือที่ยังไม่มีใครสร้าง: ${names} ก่อนหน้านั้น workflow ยังรันไม่ได้`) : '', t('Nothing was changed.', 'ยังไม่ได้แก้อะไร')].filter(Boolean).join(' ');
  const yes = swap ? t(`Yes, take ${now}`, `ใช่ รับ${now}แทน`) : t('Yes, plan it that way', 'ใช่ วางขั้นไว้รอ');
  const question = swap ? t(`Shall “${swap.name}” take ${now} instead of ${had}? (${yes} / No, keep ${had})`, `ให้ช่อง “${swap.name}” รับ${now}แทน ${had} ไหม? (${yes} / ไม่ คง ${had} ไว้)`) : t(`Shall I put in ${wanted.length > 1 ? 'steps that wait for those tools' : 'a step that waits for that tool'}? (${yes} / No, keep it as it is)`, `ให้วางขั้นที่รอเครื่องมือนั้นไว้ไหม? (${yes} / ไม่ คงเดิมไว้)`);
  return { say, question, yes, why: swap ? `takes ${swap.now} in the place of ${swap.had}` : `leans on ${names}, which nobody has made` };
}
