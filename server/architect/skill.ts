// A brief may be a skill: a SKILL.md and the files of its references, pasted or given as files. It is read whole, and laid out as one text that says which file is which and how long each is, so that the
// Architect, and whoever reads the trace, can see that nothing is missing. Nothing is cut: a brief or a skill over the limit is refused with the limit and the size, in words.
// A skill is data. It describes the work; the question says so (draft.ts SKILL_IS_DATA), and its words go inside the block of the brief, where no tag of ours can be closed or opened (ask.ts blockOf).
import { Refusal } from '../util.ts';

/** the most a brief may hold in characters, the words of the person and the files of a skill together; and the most files */
export const MOST = { brief: 20_000, skill: 100_000, files: 20, file: 60_000 } as const;
export type SkillFile = { name: string; text: string };

const n = (x: number): string => x.toLocaleString('en');
const NAME = /^(?!.*\.\.)(?!\/)[\p{L}\p{N} ._\/-]{1,120}$/u;
/** the files of a skill as they were sent: [{ name, text }], or { files: [...] }. SKILL.md first, then the rest in the order of their names */
export function skillFiles(x: unknown): SkillFile[] {
  const raw = Array.isArray(x) ? x : x && typeof x === 'object' && Array.isArray((x as { files?: unknown }).files) ? (x as { files: unknown[] }).files : null;
  if (raw === null) { if (x === undefined || x === null || x === '') return []; throw new Refusal('ส่งไฟล์ของ skill เป็นรายการ [{ name, text }]'); }
  if (raw.length > MOST.files) throw new Refusal(`skill มีได้ไม่เกิน ${MOST.files} ไฟล์ ที่ส่งมามี ${raw.length} ไฟล์ จึงยังไม่ได้อ่านอะไร`, 413);
  const files = raw.map((f, i): SkillFile => {
    const name = typeof f?.name === 'string' ? f.name.trim().replaceAll('\\', '/') : '', text = typeof f?.text === 'string' ? f.text.replaceAll('\r\n', '\n') : null;
    if (!NAME.test(name)) throw new Refusal(`ไฟล์ที่ ${i + 1} ของ skill ชื่อไม่ถูก (ใช้ตัวอักษร ตัวเลข . _ - / ได้ ห้ามมี ..)`);
    if (text === null) throw new Refusal(`ไฟล์ "${name}" ของ skill ไม่มีเนื้อความ`);
    if ([...text].length > MOST.file) throw new Refusal(`ไฟล์ "${name}" ยาว ${n([...text].length)} ตัวอักษร ไฟล์หนึ่งยาวได้ไม่เกิน ${n(MOST.file)} จึงยังไม่ได้อ่านอะไร`, 413);
    return { name, text };
  });
  if (new Set(files.map((f) => f.name)).size !== files.length) throw new Refusal('ไฟล์ของ skill มีชื่อซ้ำกัน');
  const first = (f: SkillFile) => (/(^|\/)SKILL\.md$/i.test(f.name) ? 0 : 1);
  return files.sort((a, b) => first(a) - first(b) || (a.name < b.name ? -1 : 1));
}
/** the files laid out as one text, each with its name and length, said to be whole */
export const skillText = (files: SkillFile[]): string => files.map((f) => `=== ${f.name.replace(/^.*?(?=SKILL\.md$)/i, '')} (${n([...f.text].length)} characters, whole) ===\n${f.text.trim()}`).join('\n\n');

/** the brief the Architect reads: the words of the person, then the skill when one was given. Over a limit it is refused, never cut */
export function briefOf(words: unknown, skill: unknown): { brief: string; skill: { files: { name: string; characters: number }[] } | null } {
  const said = typeof words === 'string' ? words.trim() : '', files = skillFiles(skill), letters = [...said].length;
  if (letters > MOST.brief) throw new Refusal(`งานที่เล่ายาว ${n(letters)} ตัวอักษร เล่าได้ไม่เกิน ${n(MOST.brief)} ถ้าเป็น skill ให้ส่งเป็นไฟล์ (รวมได้ ${n(MOST.skill)}) จึงยังไม่ได้ส่งให้ Architect`, 413);
  const all = files.reduce((k, f) => k + [...f.text].length, 0);
  if (all > MOST.skill) throw new Refusal(`ไฟล์ของ skill รวม ${n(all)} ตัวอักษร รับได้ไม่เกิน ${n(MOST.skill)} จึงยังไม่ได้ส่งให้ Architect`, 413);
  if (files.length && !files.some((f) => /(^|\/)SKILL\.md$/i.test(f.name))) throw new Refusal('skill ต้องมีไฟล์ SKILL.md');
  if (!files.length) return { brief: said, skill: null };
  return { brief: [said, `The skill given with this brief, ${files.length} file${files.length > 1 ? 's' : ''}, each whole:`, skillText(files)].filter(Boolean).join('\n\n'), skill: { files: files.map((f) => ({ name: f.name, characters: [...f.text].length })) } };
}
