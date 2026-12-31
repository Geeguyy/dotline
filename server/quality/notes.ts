// Knowledge as things with versions. A note is a file people write (brain/<name>.md); every time it is saved in the app, what it said is kept as things/source/note-<code>/v<N>.json, with who and when.
// So a page can say which version a note is at, whose it is, which steps read it, and that somebody changed the file outside the app. Finding (findNote) is done by code, no AI is asked.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ownerIdOf } from '../access.ts';
import type { User } from '../auth.ts';
import { linksOf, listNotes, noteBody, type Note } from '../brain.ts';
import { searchNotes } from '../brainSearch.ts';
import type { Context } from '../context.ts';
import { FORMAT, flowOf, isLink, type FlowStep, type Project } from '../project.ts';
import { readFile, walk } from '../projectParts.ts';
import { saveFile } from '../projectStore.ts';
import { draftOf } from '../publish.ts';
import { away } from '../deleted.ts';
import type { MadeStep } from '../steps/made.ts';
import { nowIso, Refusal } from '../util.ts';
import { getLive, getVersion, writeOnce } from '../versions.ts';
import { ownerOnly, putStand, stand, standsOf, textIn } from './stand.ts';

const printOf = (text: string): string => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
/** what stands in the block on top of a note: { รหัส, ที่มา, ผู้ดูแลโน้ต, ... } */
export const headOf = (text: string): Record<string, string> => Object.fromEntries((/^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '').split('\n').filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
/** a rule of the company: said so in its head. The workflow owner may propose another wording, the admin decides */
export const isRule = (text: string): boolean => { const h = headOf(text); return h['กฎของบริษัท'] === 'ใช่' || h['ชนิด'] === 'กฎ'; };
/** a note keeps its history under its code, which a new name does not change; one written by hand has no code, and goes by its name */
export const sourceId = (name: string, text: string): string => { const code = headOf(text)['รหัส'] ?? ''; return `note-${/^[a-z0-9][a-z0-9-]{0,40}$/.test(code) ? code : printOf(name).slice(0, 10)}`; };

type Kept = { version: number; name: string; at: string; by: string; why: string; print: string; text: string };
function versionsIn(project: Project, id: string): Kept[] {
  return walk(project, ['things']).files.filter((f) => f.startsWith(`things/source/${id}/`)).flatMap((f) => { const v = readFile(project, f)?.value as Record<string, any> | null; return v ? [{ version: v.version, name: v.name, at: String(v.at ?? ''), by: String(v.by ?? ''), why: String(v.why ?? ''), print: String(v.spec?.print ?? ''), text: String(v.spec?.text ?? '') }] : []; }).sort((a, b) => a.version - b.version);
}

/** after a note was saved: another version of it. The first time, what it said before is kept too, as version 1, or nobody could see what was changed. It never keeps the save itself from standing */
export function keepSource(project: Project, file: string, before: string | null, after: string, by: string, why = ''): void {
  try {
    const name = file.slice('brain/'.length, -'.md'.length), id = sourceId(name, after), had = versionsIn(project, id), dir = path.join(project.dir, 'things', 'source', id);
    if ([path.join(project.dir, 'things'), path.join(project.dir, 'things', 'source'), dir].some(isLink)) return;
    const add = (version: number, text: string, who: string, at: string, reason: string) => writeOnce(path.join(dir, `v${version}.json`), { formatVersion: FORMAT, kind: 'source', id, version, name, what: '', at, by: who, why: reason, state: 'registered', needs: [], touches: [], notes: [name], spec: { print: printOf(text), text } });
    if (had.at(-1)?.print === printOf(after)) return;
    fs.mkdirSync(dir, { recursive: true });
    let n = had.at(-1)?.version ?? 0;
    const outside = before !== null && had.at(-1)?.print !== printOf(before);
    if (outside) add(++n, before, '', nowIso(), had.length ? 'แก้นอกแอป' : 'ก่อนเริ่มเก็บประวัติ');
    add(++n, after, by, nowIso(), why);
  } catch (error) { console.error('เก็บประวัติของโน้ตไม่ได้:', error); }
}

type Reader = { version: string | null; steps: Map<string, string[]> }; // the name of a note → the steps that read it
const readsAll = (s: FlowStep): boolean => ['llm-draft', 'llm-judge', 'check-cite'].includes(s.kind); // the reply workflow gives every note of a version to these
function readersIn(steps: FlowStep[], names: string[]): Map<string, string[]> {
  return new Map(names.map((n) => [n, steps.filter((s) => (s as MadeStep).notes?.includes(n) || readsAll(s) || ((s as MadeStep).rules ?? []).some((r) => r.rule === 'only-listed' && r.note === n)).map((s) => s.name)]));
}
/** who reads which note: in the version in use, and in the draft of a project that is drawn on the pages */
function readers(context: Context): { live: Reader; draft: Reader | null } {
  const { project, db } = context, id = project.hasWorkflow ? getLive(db, project.workflowDir).version : '', version = id ? getVersion(project.workflowDir, id) : null;
  let draft: Reader | null = null;
  if (project.made || !project.hasWorkflow) try { const d = draftOf(context).version; if (d.flow?.steps.length) draft = { version: 'draft', steps: readersIn(d.flow.steps, Object.keys(d.notes)) }; } catch (error) { if (!(error instanceof Refusal)) throw error; /* a draft that cannot be read says so on its own page */ }
  return { live: { version: version?.id ?? null, steps: version ? readersIn(flowOf(project, version).steps, Object.keys(version.notes)) : new Map() }, draft };
}

export function notesPage(context: Context, user: User) {
  const { project, db } = context, { live, draft } = readers(context), version = live.version ? getVersion(project.workflowDir, live.version) : null;
  const historyOf = (id: string, kept: Kept[]) => { const how = standsOf(context, 'note', id); return kept.map(({ version: v, name, at, by, why, text, print }) => ({ version: v, name, at, by, why, text: noteBody(text).trim(), ...how(v, print) })); };
  const notes = listNotes(project.brainDir).map((n) => {
    const head = headOf(n.text), kept = versionsIn(project, sourceId(n.name, n.text)), last = kept.at(-1), inUse = version?.notes[n.name];
    return {
      name: n.name, id: sourceId(n.name, n.text), hash: n.hash, text: noteBody(n.text).trim(), source: head['ที่มา'] ?? '', keeper: head['ผู้ดูแลโน้ต'] ?? '', rule: isRule(n.text),
      version: last?.version ?? null, at: last?.at ?? null, by: last?.by ?? null, outside: Boolean(last) && last!.print !== printOf(n.text), history: historyOf(sourceId(n.name, n.text), kept), rev: readFile(project, `brain/${n.name}.md`)?.rev ?? null,
      live: live.version && { version: live.version, steps: live.steps.get(n.name) ?? [], same: inUse ? inUse.hash === n.hash : null }, draft: draft && { steps: draft.steps.get(n.name) ?? [] },
    };
  });
  // put aside: the file lies in Deleted, from where one press brings it back, and its versions are still here
  const aside = away(context.config).filter((a) => a.project === project.id && a.file?.startsWith('brain/')).map((a) => { const name = path.basename(a.file!, '.md'), text = textIn(a.dir, a.file!), id = sourceId(name, text); return { name, id, entry: a.entry, at: a.at, text: noteBody(text).trim(), history: historyOf(id, versionsIn(project, id)) }; }).filter((a, i, all) => !notes.some((n) => n.id === a.id) && all.findIndex((b) => b.id === a.id) === i);
  return { notes, away: aside, live: live.version, mine: ownerIdOf(db, project.id) === user.id, drawn: project.made || !project.hasWorkflow };
}

// words of a question that say nothing of what it is about
const EMPTY = new Set('ได้ ไหม มั้ย หรือ เปล่า อะไร อย่างไร ยังไง เท่าไร เท่าไหร่ กี่ เมื่อไร เมื่อไหร่ ที่ไหน ไหน ครับ ค่ะ คะ นะ บ้าง ต้อง ควร จะ มี เป็น คือ ที่ ให้ ใน ของ และ กับ แล้ว ก็ ว่า ไป มา อยู่ ขอ ฉัน ผม เรา คน หน่อย เลย อยาก ถาม ทำ ตอน ถ้า ช่วย ด้วย มาก ดี นี้'.split(' ')), cut = new Intl.Segmenter('th', { granularity: 'word' });
const allWords = (text: string): string[] => [...cut.segment(text)].map((x) => x.segment);
const wordsIn = (text: string): string[] => [...new Set([...cut.segment(text.toLowerCase())].filter((x) => x.isWordLike).map((x) => x.segment).filter((w) => [...w].length > 1 && !EMPTY.has(w)))];
const linesIn = (n: Note): string[] => noteBody(n.text).split('\n').map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').replaceAll('**', '').replace(/\[\[([^\]]+)\]\]/g, '$1').trim()).filter((l) => l && !l.startsWith('#') && l !== 'ข้อมูลสมมติ');
/** "ถามแบบนี้ เจอโน้ตไหน": the notes a question is about, found by the words in them (a word in the name counts twice; the search of the Brain page, by letters, may find one more), each with the line that
 *  says it, the words it does not have, and the steps that are given that note. What no step reads, the AI never sees */
export function findNote(context: Context, body: { question?: unknown }) {
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : '';
  if (!question) throw new Refusal('พิมพ์คำถามแบบที่คนจะถามก่อน');
  const all = listNotes(context.project.brainDir), asked = wordsIn(question), letters = new Set(searchNotes(all, question).hits.filter((h) => h.reason === 'found').map((h) => h.name)), { live, draft } = readers(context), at = draft ?? live;
  const scored = all.map((n) => { const body_ = `${n.name}\n${linesIn(n).join('\n')}`.toLowerCase(), own = new Set(allWords(body_)), has = asked.filter((w) => own.has(w) || ([...w].length > 3 && body_.includes(w))); // a short word has to stand by itself: "รถ" is not in "อังคารถึง"
    return { n, has, score: has.length + has.filter((w) => n.name.toLowerCase().includes(w)).length + (letters.has(n.name) ? 0.5 : 0) }; });
  const found = scored.filter((x) => x.has.length >= asked.length * 0.4 && x.has.length || letters.has(x.n.name)).sort((a, b) => b.score - a.score).slice(0, 3).map(({ n, has }) => {
    const share = (l: string) => has.filter((w) => l.toLowerCase().includes(w)).length;
    return { name: n.name, line: [...linesIn(n)].sort((a, b) => share(b) - share(a))[0] ?? '', has, lacks: asked.filter((w) => !has.includes(w)), steps: at.steps.get(n.name) ?? [] };
  });
  return { question, found, of: at === draft ? 'draft' : live.version, notes: all.length, words: asked };
}

/** the words of a note as a file: the lines on its top that nobody asked to change stay */
export function noteFile(before: string | null, given: { text: string; source?: string; keeper?: string; rule?: boolean }): string {
  const head = headOf(before ?? ''), set = (k: string, v: string | undefined) => { if (v === undefined) return; if (v.trim()) head[k] = v.replace(/\s+/g, ' ').trim(); else delete head[k]; };
  set('ที่มา', given.source); set('ผู้ดูแลโน้ต', given.keeper); if (given.rule !== undefined) { set('กฎของบริษัท', given.rule ? 'ใช่' : ''); if (!given.rule && head['ชนิด'] === 'กฎ') head['ชนิด'] = 'นโยบาย'; }
  const lines = Object.entries(head).map(([k, v]) => `${k}: ${v}`);
  return `${lines.length ? `---\n${lines.join('\n')}\n---\n` : ''}${given.text.trim()}\n`;
}
/** writes a note of the project's own Brain, as its page of files would. by: whose words stand in its history; hash: the note as they saw it */
export function writeNote(context: Context, user: User, name: string, text: string, seen: string | null, why: string): void {
  const now = readFile(context.project, `brain/${name}.md`), hash = listNotes(context.project.brainDir).find((n) => n.name === name)?.hash ?? null;
  if (hash !== seen) throw new Refusal(`มีคนแก้โน้ต "${name}" หลังจากที่เขียนข้อเสนอนี้ อ่านโน้ตตอนนี้ก่อน`, 409);
  saveFile(context, user, { path: `brain/${name}.md`, value: text, base: now?.rev ?? null }, why);
}
/** a note of a Brain that runs, changed by the workflow owner. A rule of the company is not theirs to change: it goes to the admin as a proposal (proposals.ts) */
export function saveNote(context: Context, user: User, body: Record<string, unknown>) {
  const { project, db } = context, name = String(body.name ?? '').trim().normalize('NFC'), text = String(body.text ?? '').trim(), why = String(body.why ?? '').trim().slice(0, 300), old = listNotes(project.brainDir).find((n) => n.name === name) ?? null;
  if (ownerIdOf(db, project.id) !== user.id) throw new Refusal('แก้ความรู้ที่ใช้จริงได้เฉพาะเจ้าของ workflow เก็บเป็นร่างไว้แล้วบอกเจ้าของได้', 403);
  if (!name || !text) throw new Refusal('ใส่ชื่อโน้ตและเนื้อหาก่อน');
  if (/[/\\]|^\./.test(name) || [...name].length > 60) throw new Refusal('ชื่อโน้ตเป็นชื่อไฟล์ด้วย ใช้ไม่เกิน 60 ตัว ไม่มี / และไม่ขึ้นต้นด้วยจุด');
  if (old && !why) throw new Refusal('บอกก่อนว่าแก้เพราะอะไร');
  if (old && isRule(old.text)) throw new Refusal(`"${name}" เป็นกฎของบริษัท ส่งเป็นข้อเสนอให้ผู้ดูแลตัดสิน`, 409, { rule: true });
  writeNote(context, user, name, noteFile(old?.text ?? null, { text, source: body.source as string | undefined, keeper: body.keeper as string | undefined, rule: typeof body.rule === 'boolean' ? body.rule : undefined }), typeof body.seen === 'string' ? body.seen : null, why);
  const now = listNotes(project.brainDir).find((n) => n.name === name)!, id = sourceId(name, now.text), last = versionsIn(project, id).at(-1);
  if (body.approve === true && last) putStand(context, user, 'approve', 'note', { id, name, version: last.version, print: last.print });
  return { ok: true, name, id, links: linksOf(text) };
}
/** a person's yes to the note as it stands now, or that yes taken back: the owner of the project alone, as with a change of it. seen: the words they had before them */
export function standNote(context: Context, user: User, body: Record<string, unknown>) {
  const { project } = context, one = listNotes(project.brainDir).find((n) => sourceId(n.name, n.text) === body.id); if (!one) throw new Refusal('This note is not here any more.', 404, { code: 'note_gone' });
  ownerOnly(context, user); if (isRule(one.text)) throw new Refusal('This note is a rule of the company. The admin decides on it.', 409, { code: 'note_rule', rule: true });
  const id = sourceId(one.name, one.text), print = printOf(one.text), had = versionsIn(project, id), fresh = body.seen === one.hash;
  // written by hand outside the app: what stands there is kept as a version first, and nobody is said to have written it
  if (fresh && body.what === 'approve' && had.at(-1)?.print !== print) keepSource(project, `brain/${one.name}.md`, null, one.text, '', had.length ? 'แก้นอกแอป' : 'ก่อนเริ่มเก็บประวัติ');
  return stand(context, user, 'note', body, { id, name: one.name, versions: versionsIn(project, id), fresh });
}
