// What a person changes by hand in Engineering: the steps with the canvas beside them, and the goal, the name, the description and the owner of the project. One press is one save: it names the revision it
// was made on, is checked whole, and is written whole or not at all (projectStore.ts saveTogether). Each is kept as it was and as it became (studio_edits), so Undo and Redo are the server's and outlive a
// restart: a list for each person in each project. Nothing is taken back over something newer: when the draft is not as the change left it, Undo says who came in between and changes nothing.
import crypto from 'node:crypto';
import { ownerIdOf } from '../access.ts';
import { keptOf } from '../appAgents/trace.ts';
import type { Draft } from '../architect/change.ts';
import { bare, decided, FILES, seenOf, TALK_FILE, written } from '../architect/studio.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import { caseFilePath } from '../caseFiles.ts';
import type { Context } from '../context.ts';
import fs from 'node:fs';
import path from 'node:path';
import { answering } from '../atWork.ts';
import { readFile } from '../projectParts.ts';
import { saveTogether, type Together } from '../projectStore.ts';
import { nowIso, Refusal, sha16 } from '../util.ts';
import { CANVAS_FILE, cleanCanvas, readCanvas, type Canvas } from './canvas.ts';
import { saidRows } from './lacks.ts';
import type { Word } from './proposal.ts';
import { turnAway } from './talk.ts';
import { putWords, takeWords, wordRows, type WordRow } from './words.ts';

type Item = Record<string, any>;
type Row = { id: number; mark: string; project: string; by_user: number; at: string; sort: 'draft' | 'words'; label: string; act: string | null; ref: string | null; run_id: string | null; before: string; after: string; talk: string | null; before_seen: string; after_seen: string; state: 'done' | 'undone' };
type Now = ReturnType<typeof written>;
const KEEP = 60; // how many steps back a person has in one project; the order asks for at least 30
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), plain = (x: unknown): x is Item => Boolean(x) && typeof x === 'object' && !Array.isArray(x), same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const no = (code: string, words: string, status = 409, more: Item = {}): Refusal => new Refusal(words, status, { code, ...more }), stale = (words: string): Refusal => no('draft_stale', words, 409, { stale: true });
const put = (thread: Item[], i: number, x: Item): Item[] => thread.map((y, n) => (n === i ? x : y));
const short = (x: unknown, most: number): string | null => (typeof x === 'string' && x.trim() ? [...x.trim()].slice(0, most).join('') : null);

// ---------- the list ----------
const PARTS = ['steps', 'fields', 'outputs', 'cases', 'canvas'] as const;
type Parts = Partial<Record<(typeof PARTS)[number], unknown>>;
const partsOf = (draft: Draft, canvas: Canvas): Required<Parts> => ({ steps: draft.steps, fields: draft.fields, outputs: draft.outputs ?? [], cases: draft.cases, canvas });
const changed = (a: Parts, b: Parts): [Parts, Parts] => { const keys = PARTS.filter((k) => !same(a[k], b[k])); return [Object.fromEntries(keys.map((k) => [k, a[k]])), Object.fromEntries(keys.map((k) => [k, b[k]]))]; };
const rowsOf = (context: Pick<Context, 'db'>, project: string, person: number, state: 'done' | 'undone'): Row[] => context.db.prepare('SELECT * FROM studio_edits WHERE project = ? AND by_user = ? AND state = ? ORDER BY id').all(project, person, state) as Row[];
type Edit = Pick<Row, 'mark' | 'sort' | 'label' | 'act' | 'before_seen' | 'after_seen'> & { ref?: unknown; run?: string | null; before: Item; after: Item; talk?: Item | null };
/** one more in the list of this person. What they had taken back before is no way forward any more */
function add(context: Context, user: User, e: Edit): void {
  const { db } = context, project = context.project.id;
  db.prepare("DELETE FROM studio_edits WHERE project = ? AND by_user = ? AND state = 'undone'").run(project, user.id);
  db.prepare('INSERT INTO studio_edits (mark, project, by_user, at, sort, label, act, ref, run_id, before, after, talk, before_seen, after_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(e.mark, project, user.id, nowIso(), e.sort, e.label, e.act, e.ref ? JSON.stringify(e.ref) : null, e.run ?? null, JSON.stringify(e.before), JSON.stringify(e.after), e.talk ? JSON.stringify(e.talk) : null, e.before_seen, e.after_seen);
  db.prepare("DELETE FROM studio_edits WHERE project = ? AND by_user = ? AND id NOT IN (SELECT id FROM studio_edits WHERE project = ? AND by_user = ? ORDER BY id DESC LIMIT ?)").run(project, user.id, project, user.id, KEEP);
}
const mark = (): string => crypto.randomUUID();
const refOf = (x: unknown): Item | null => (plain(x) && ['step', 'canvas', 'goal', 'settings', 'case'].includes(x.kind) ? { kind: x.kind, ...(typeof x.id === 'string' ? { id: x.id.slice(0, 80) } : {}) } : null);

/** what the pages show of it: the names for the menu of Undo, the lines of Recent activity, and when something of the draft was last kept */
export function editsOf(context: Pick<Context, 'db'>, project: string, person: number) {
  const names = (state: 'done' | 'undone') => rowsOf(context, project, person, state).map((r) => ({ label: r.label, at: r.at, run: r.run_id }));
  const all = context.db.prepare("SELECT studio_edits.*, users.display_name AS name FROM studio_edits JOIN users ON users.id = by_user WHERE project = ? AND state = 'done' ORDER BY studio_edits.id").all(project) as (Row & { name: string })[], last = all.findLast((r) => r.sort === 'draft');
  return { past: names('done'), future: names('undone'), lines: all.filter((r) => r.act && !r.run_id).slice(-60).map((r) => ({ id: r.id, at: r.at, by: r.by_user, name: r.name, text: r.act, ref: r.ref ? JSON.parse(r.ref) : null })), last: last ? { at: last.at, by: last.by_user, name: last.name } : null };
}

/** a page that got no answer sends the same press again, under the same mark: what did arrive is not done twice */
const markOf = (body: Item): string => (typeof body.mark === 'string' && /^[A-Za-z0-9-]{16,60}$/.test(body.mark) ? body.mark : mark());
const doneAs = (context: Context, user: User, body: Item) => (typeof body.mark === 'string' ? context.db.prepare('SELECT * FROM studio_edits WHERE mark = ? AND project = ? AND by_user = ?').get(body.mark, context.project.id, user.id) as Row | undefined : undefined);

// ---------- the steps and the canvas ----------
const PLACE = { steps: FILES.steps, outputs: FILES.steps, fields: FILES.fields, cases: FILES.cases, canvas: CANVAS_FILE } as const;
/** the files that hold these parts, each with the rest of what it held */
function filesOf(now: Now, parts: Parts): Together {
  const out: Together = [], has = (k: keyof Parts) => k in parts;
  if (has('steps') || has('outputs')) out.push({ path: PLACE.steps, value: { ...bare(now.read.steps?.value), steps: parts.steps ?? now.draft.steps, outputs: parts.outputs ?? now.draft.outputs ?? [] } });
  if (has('fields')) out.push({ path: PLACE.fields, value: { ...bare(now.read.fields?.value), fields: parts.fields } });
  if (has('cases')) out.push({ path: PLACE.cases, value: { ...bare(now.read.cases?.value), cases: parts.cases } });
  if (has('canvas')) out.push({ path: PLACE.canvas, value: parts.canvas });
  return out;
}
const basesOf = (now: Now): Record<string, string | null> => ({ [FILES.steps]: now.read.steps?.rev ?? null, [FILES.fields]: now.read.fields?.rev ?? null, [FILES.cases]: now.read.cases?.rev ?? null, [CANVAS_FILE]: now.canvasRev, [TALK_FILE]: now.talkRev });
const laid = (now: Now, parts: Parts): { draft: Draft; canvas: Canvas } => { const all = { ...partsOf(now.draft, now.canvas), ...parts } as { steps: Item[]; fields: Item[]; cases: Item[]; outputs: Item[]; canvas: Canvas }; return { draft: { steps: all.steps, fields: all.fields, cases: all.cases, ...(all.outputs.length ? { outputs: all.outputs } : {}) }, canvas: all.canvas }; };

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/, WHO = ['ai', 'code', 'person', 'machine', 'page'];
/** the rows as they were sent. How a step is wired is what the check of the design is for; here only what no page could draw or read again is refused */
function rowsIn(sent: unknown, was: Draft): Pick<Draft, 'steps' | 'fields' | 'outputs'> {
  if (!plain(sent) || Object.keys(sent).some((k) => !['steps', 'fields', 'outputs'].includes(k))) throw no('draft_invalid', 'A draft is its steps, its inputs and its outputs.', 400);
  const of = (k: 'steps' | 'fields' | 'outputs', what: string, more: (x: Item) => boolean = () => true): Item[] => {
    const rows = sent[k] ?? [], known = new Set(list(was[k]).map((x) => x.id)), seen = new Set<string>(); if (!Array.isArray(rows) || rows.length > 200) throw no('draft_invalid', `At most 200 ${what}s.`, 400);
    rows.forEach((x, i) => {
      if (!plain(x) || (x.name !== undefined && (typeof x.name !== 'string' || [...x.name].length > 300)) || !more(x)) throw no('draft_invalid', `One ${what} is not written in a way the app can read.`, 400);
      if (!known.has(x.id) && !(typeof x.id === 'string' && ID.test(x.id))) throw no('draft_invalid', `The id of a new ${what} is letters, digits, - and _.`, 400);
      const id = String(x.id ?? `s${i + 1}`); if (seen.has(id)) throw no('draft_invalid', `Two ${what}s have the id “${id.slice(0, 60)}”.`, 400); seen.add(id);
    });
    return rows;
  };
  const steps = of('steps', 'step', (x) => (x.who === undefined || WHO.includes(x.who)) && (x.does === undefined || typeof x.does === 'string') && (x.tool === undefined || x.tool === null || typeof x.tool === 'string') && (x.with === undefined || plain(x.with)) && (x.check === undefined || Array.isArray(x.check))), fields = of('fields', 'input', (x) => typeof x.name === 'string'), outputs = of('outputs', 'output');
  return { steps, fields, ...(outputs.length ? { outputs } : {}) };
}
const wordsIn = (x: unknown, most = 20, long = 300): boolean => Array.isArray(x) && x.length <= most && x.every((y) => typeof y === 'string' && y.trim() !== '' && [...y].length <= long);
/** the cases as they were sent. What a page writes of a case is checked; the rest of it (where it came from, the answer it judges) stays as it was. An important case is not let go without the reason a second person reads */
function casesIn(sent: unknown, was: Item[]): Item[] {
  const bad = (words: string, code = 'draft_invalid') => no(code, words, 400), seen = new Set<string>(), old = new Map(was.map((c) => [c.id, c]));
  if (!Array.isArray(sent) || sent.length > 200) throw bad('At most 200 test cases.');
  const writes: Record<string, (x: any) => boolean> = { id: (x) => typeof x === 'string', name: (x) => typeof x === 'string' && Boolean(x.trim()) && [...x].length <= 80, given: (x) => typeof x === 'string' && [...x].length <= 20_000, input: (x) => plain(x) && Object.values(x).every((y) => typeof y === 'string' && [...y].length <= 20_000), files: (x) => plain(x) && Object.values(x).every((y: any) => plain(y) && caseFilePath({ dir: '' }, String(y.id)) !== null && typeof y.name === 'string' && [...y.name].length <= 200 && Number.isInteger(y.bytes)), empty: (x) => x === true, expect: (x) => typeof x === 'string' && [...x].length <= 300, must: (x) => wordsIn(x), not: (x) => wordsIn(x), important: (x) => typeof x === 'boolean', markWhy: (x) => typeof x === 'string' && [...x].length <= 300, at: (x) => typeof x === 'string' && x.length <= 40, off: (x) => x === null || (typeof x === 'string' && [...x].length <= 300) };
  for (const c of sent) {
    if (!plain(c)) throw bad('One test case is not written in a way the app can read.');
    const had = old.get(c.id); if (seen.has(c.id)) throw bad(`Two test cases have the number “${String(c.id).slice(0, 60)}”.`); seen.add(c.id); if (had && same(had, c)) continue;
    if (!had && !/^C-\d{1,6}$/.test(String(c.id))) throw bad('The number of a new test case is C- and a number.');
    for (const k of new Set([...Object.keys(c), ...Object.keys(had ?? {})])) if (!same(c[k], had?.[k]) && !(k in writes ? c[k] === undefined || writes[k](c[k]) : false)) throw bad(`“${k}” of the test case “${String(c.name ?? c.id).slice(0, 60)}” is not written in a way the app can read.`);
    if (typeof c.name !== 'string' || !(String(c.given ?? '').trim() || (plain(c.input) && Object.values(c.input).some((x) => String(x).trim())) || c.empty === true || Object.keys(c.files ?? {}).length)) throw bad('A test case has a name and something that goes in.');
    if (!String(c.expect ?? '').trim() && !list(c.must).length && !['ask', 'reject'].includes(c.want) && !c.reply) throw bad('A test case says what the right answer has.');
  }
  for (const c of was) if (c.important === true && !c.off) { const next = sent.find((x) => x.id === c.id); if (!next || next.off) throw bad(`“${c.name}” is important. Take the mark off first, with the reason, and then take the case out.`, 'case_important'); if (next.important !== true && !String(next.markWhy ?? '').trim()) throw bad(`Say why “${c.name}” is not important any more: a second person reads it before the next version is turned on.`, 'case_important'); }
  return sent;
}
/** one press on the canvas, or on a test case: the draft and the drawing as they became, with the revision they were drawn on. Everything is checked before anything is written */
export function saveDraft(context: Context, user: User, body: Item) {
  if (Object.keys(body).some((k) => !['base', 'draft', 'canvas', 'cases', 'label', 'act', 'ref', 'mark'].includes(k)) || ('cases' in body && ('draft' in body || 'canvas' in body))) throw no('draft_invalid', 'A save is the draft and the canvas, or the test cases, and the revision they were changed on.', 400);
  const label = short(body.label, 300); if (!label) throw no('draft_invalid', 'A save says what was changed.', 400);
  const now = written(context), twice = doneAs(context, user, body); if (twice) return { ok: true, print: now.print, seen: twice.after_seen, same: true };
  if (body.base !== now.seen) throw stale(newer(context, user, now.seen, 'so your last change was not saved'));
  const only = 'cases' in body, sent = only ? now.draft : rowsIn(body.draft, now.draft), draft: Draft = { ...sent, steps: sent.steps, fields: sent.fields, cases: only ? casesIn(body.cases, now.draft.cases) : now.draft.cases }, owner = ownerIdOf(context.db, context.project.id);
  // an approver who has left the project since stays where they were named: the check of the design is the place that says so, not every save
  const members = [...(context.db.prepare('SELECT user_id AS id FROM project_members WHERE project_id = ?').all(context.project.id) as { id: number }[]).map((x) => x.id), ...(owner === null ? [] : [owner]), ...Object.values(now.canvas.steps).flatMap((s) => (typeof s.who === 'number' ? [s.who] : []))];
  const canvas = only || (same(body.canvas, now.canvas) && same(sent.steps, now.draft.steps) && same(sent.fields, now.draft.fields) && same(sent.outputs ?? [], now.draft.outputs ?? [])) ? now.canvas : cleanCanvas(body.canvas, draft, members);
  const [before, after] = changed(partsOf(now.draft, now.canvas), partsOf(draft, canvas));
  if (!Object.keys(after).length) return { ok: true, print: now.print, seen: now.seen, same: true };
  const m = markOf(body), edit: Edit = { mark: m, sort: 'draft', label, act: short(body.act, 600), ref: refOf(body.ref), before, after, before_seen: now.seen, after_seen: seenOf(draft, canvas) };
  saveTogether(context, user, m, filesOf(now, after), basesOf(now), () => add(context, user, edit));
  const then = written(context); return { ok: true, print: then.print, seen: then.seen };
}
/** why a page is not on the newest: who changed it, when the server knows */
function newer(context: Context, user: User, seen: string, then: string): string {
  const r = context.db.prepare("SELECT users.id, users.display_name AS name FROM studio_edits JOIN users ON users.id = by_user WHERE project = ? AND after_seen = ? ORDER BY studio_edits.id DESC LIMIT 1").get(context.project.id, seen) as { id: number; name: string } | undefined;
  return `The draft was changed ${!r ? 'elsewhere' : r.id === user.id ? 'by you in another window' : `by ${r.name}`} since this page read it, ${then}. The newest draft is shown now.`;
}

// ---------- the goal, the name, the description and the owner ----------
type Words = { name: string; about: string; goal: string };
const wordsNow = (context: Context): Words => { const v = readFile(context.project, 'project.json')?.value as Item | null; return { name: String(v?.name ?? context.project.name), about: String(v?.about ?? ''), goal: String(v?.goal ?? '') }; };
/** the rows of what the Architect said that a person put aside as not wanted (lacks.ts). They stand in the talk, beside what was said */
const asideOf = (talk: Item): string[] => list(talk.aside), printed = (words: Words, owner: number | null, aside: string[]): string => sha16(JSON.stringify([words, owner, ...(aside.length ? [aside] : [])]));
/** the revision of what Settings, the goal and the rows that were put aside show. It is apart from the draft's, so that writing a goal closes no open proposal */
export const wordsSeen = (context: Context): string => printed(wordsNow(context), ownerIdOf(context.db, context.project.id), asideOf(bare(readFile(context.project, TALK_FILE)?.value)));
/** where a part of the words is written: what was put aside in the talk, the rest in project.json */
function wordFiles(context: Context, { aside, ...rest }: Item): { files: Together; base: Record<string, string | null> } {
  const talk = readFile(context.project, TALK_FILE), base = { [PROJECT]: readFile(context.project, PROJECT)?.rev ?? null, [TALK_FILE]: talk?.rev ?? null };
  // the Architect writes its answer into the same file
  if (aside && answering(context.db, context.project.id).some((p) => /^\/api\/architect\//.test(p))) throw no('busy', 'The Architect is answering in this project. Wait for its answer.');
  return { base, files: [...(Object.keys(rest).length ? [{ path: PROJECT, value: rest }] : []), ...(aside ? [{ path: TALK_FILE, value: { ...bare(talk?.value), aside: aside.length ? aside : undefined } }] : [])] };
}
/** who may be given the project: the builders of the company whose accounts are open */
export const ownersOf = (context: Pick<Context, 'db'>, company: string): { id: number; name: string }[] => context.db.prepare("SELECT id, display_name AS name FROM users WHERE company_id = ? AND role = 'builder' AND active = 1 ORDER BY display_name").all(company) as { id: number; name: string }[];
export function saveWords(context: Context, user: User, body: Item) {
  if (Object.keys(body).some((k) => !['base', 'name', 'about', 'goal', 'owner', 'aside', 'label', 'act', 'ref', 'mark'].includes(k))) throw no('words_invalid', 'Only the goal, the name, the description, the owner and what is not wanted are saved here.', 400);
  const { project, db } = context, was = wordsNow(context), seen = wordsSeen(context), label = short(body.label, 300); if (!label) throw no('words_invalid', 'A save says what was changed.', 400);
  const twice = doneAs(context, user, body); if (twice) return { ok: true, words: twice.after_seen, same: true };
  if (body.base !== seen) throw no('words_stale', 'The goal or the settings of this project were changed elsewhere since this page read them, so nothing was saved. What you wrote is still in the form.', 409, { stale: true });
  const line = (x: unknown): string => String(x ?? '').replace(/\s+/g, ' ').trim(), next: Words = { ...was };
  if (body.name !== undefined) { next.name = line(body.name); if (!next.name || [...next.name].length > 60) throw no('words_invalid', 'Give the project a name of at most 60 characters.', 400); }
  if (body.about !== undefined) { next.about = line(body.about); if ([...next.about].length > 160 || (!next.about && project.hasWorkflow)) throw no('words_invalid', 'Say in at most 160 characters what the project is for.', 400); }
  if (body.goal !== undefined) { if (typeof body.goal !== 'string' || !body.goal.trim() || [...body.goal].length > 20_000) throw no('words_invalid', 'Write the goal, in at most 20,000 characters.', 400); next.goal = body.goal.trim(); }
  const had = ownerIdOf(db, project.id), owner = body.owner === undefined ? had : Number(body.owner), moves = owner !== had;
  if (moves && had !== user.id) throw no('not_owner', 'Only the owner of the project can give it to somebody else. An admin of the company can too, in Admin.', 403);
  if (moves && !ownersOf(context, project.company).some((x) => x.id === owner)) throw no('words_invalid', 'The owner is a builder of this company whose account is open.', 400);
  const talk = bare(readFile(project, TALK_FILE)?.value), put0 = asideOf(talk), put1 = body.aside === undefined || put0.includes(body.aside) ? put0 : [...put0, body.aside as string];
  if (body.aside !== undefined && !saidRows(talk).some((r) => r.id === body.aside)) throw no('words_invalid', 'Only what the Architect said it cannot do, or that has to be written, can be put aside.', 400);
  const keys = (['name', 'about', 'goal'] as const).filter((k) => next[k] !== was[k]), puts = put1 !== put0; if (!keys.length && !moves && !puts) return { ok: true, words: seen, same: true };
  const m = markOf(body), sub = (x: Words, aside: string[]): Item => ({ ...Object.fromEntries(keys.map((k) => [k, x[k]])), ...(puts ? { aside } : {}) }), { files, base } = wordFiles(context, sub(next, put1)), giveOwner = () => {
    const nameOf = (id: number | null) => (db.prepare('SELECT username FROM users WHERE id = ?').get(id) as { username: string } | undefined)?.username ?? null;
    db.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'builder') ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'builder'").run(project.id, owner); db.prepare('UPDATE projects SET owner_id = ? WHERE id = ?').run(owner, project.id);
    record(db, user, 'project.owner', project.id, { from: nameOf(had), to: nameOf(owner) });
  };
  // who owns a project is no step of a list: giving it away is not taken back by a press, and what was written before is not undone past it
  const kept = () => { if (moves) giveOwner(); if (keys.length || puts) add(context, user, { mark: m, sort: 'words', label, act: short(body.act, 600), ref: refOf(body.ref), before: sub(was, put0), after: sub(next, put1), before_seen: seen, after_seen: printed(next, owner, put1) }); };
  saveTogether(context, user, m, files, base, kept);
  return { ok: true, words: wordsSeen(context) };
}

// ---------- back and forward ----------
/** one press of Undo or Redo: the newest of this person's own changes that stands, or the last they took back. label: the one the page showed, so that a press never does another than the one that was read */
export function turnEdit(context: Context, user: User, body: Item) {
  const back = body.what === 'undo'; if (!back && body.what !== 'redo') throw no('no_such_press', 'There is no such press.', 400);
  const twice = doneAs(context, user, body); if (twice) return { ok: true, label: twice.label, same: true };
  const rows = rowsOf(context, context.project.id, user.id, back ? 'done' : 'undone'), r = back ? rows.at(-1) : rows[0]; if (!r) throw no('nothing_to_turn', back ? 'There is nothing to undo.' : 'There is nothing to redo.');
  if (body.label !== undefined && body.label !== r.label) throw stale(`The list of changes is not the one this page showed, so nothing was ${back ? 'undone' : 'redone'}. The newest is shown now.`);
  const now = written(context), seen = r.sort === 'draft' ? now.seen : wordsSeen(context), needs = back ? r.after_seen : r.before_seen;
  if (seen !== needs) throw no('undo_closed', `“${r.label}” cannot be ${back ? 'undone' : 'redone'}: ${r.sort === 'draft' ? 'the draft' : 'the goal or a setting'} was changed ${between(context, user, seen)} since. Nothing was changed.`, 409, { stale: true });
  const parts = JSON.parse(back ? r.before : r.after) as Item, m = markOf(body), turn = () => { context.db.prepare('UPDATE studio_edits SET state = ?, mark = ? WHERE id = ?').run(back ? 'undone' : 'done', m, r.id); };
  if (r.sort === 'words') { const { files, base } = wordFiles(context, parts); saveTogether(context, user, m, files, base, turn); return { ok: true, label: r.label }; }
  if ('files' in parts) { turnPack(context, user, r, back, now, m, turn); return { ok: true, label: r.label, ...laidPrint(context) }; }
  const files = filesOf(now, parts), kept = r.talk ? JSON.parse(r.talk) as { item: Item; top: Item } : null;
  const here = r.run_id && kept ? list(now.talk.thread).some((x) => x.runId === r.run_id && x.who !== 'me') : false; if (here) files.push({ path: TALK_FILE, value: talkAfter(now, r.run_id!, kept!, back) });
  saveTogether(context, user, m, files, basesOf(now), () => { turn(); if (r.run_id && kept && !here) turnAway(context, r.run_id, (x) => itemAfter(x, kept.item, back)); });
  if (r.run_id) decided(context, r.run_id, back ? 'Undo' : 'Apply', user, back ? {} : { output: 'Done again with Redo' });
  return { ok: true, label: r.label, ...laidPrint(context) };
}
const laidPrint = (context: Context) => { const w = written(context); return { print: w.print, seen: w.seen }; };
function between(context: Context, user: User, seen: string): string {
  const r = context.db.prepare('SELECT users.id, users.display_name AS name, label FROM studio_edits JOIN users ON users.id = by_user WHERE project = ? AND after_seen = ? AND state = ? ORDER BY studio_edits.id DESC LIMIT 1').get(context.project.id, seen, 'done') as { id: number; name: string; label: string } | undefined;
  return r ? `by ${r.id === user.id ? 'you' : r.name} (“${r.label}”)` : 'elsewhere';
}

// ---------- Apply of a proposal stands in the same list ----------
const itemAfter = (x: Item, applied: Item, back: boolean): Item => (back ? { ...x, ...(x.first ? { kind: 'draft' } : {}), state: 'undone' } : applied);
function talkAfter(now: Now, run: string, kept: { item: Item; top: Item }, back: boolean): Item {
  const thread = list(now.talk.thread), i = thread.findIndex((x) => x.runId === run && x.who !== 'me'); if (i < 0) return now.talk;
  return back ? { ...now.talk, undo: null, ...(thread[i].first ? { runId: null } : {}), thread: put(thread, i, itemAfter(thread[i], kept.item, true)) } : { ...now.talk, ...kept.top, thread: put(thread, i, kept.item) };
}
// One Apply writes all the parts of a proposal in the one save: the draft, the canvas, the goal and the name, the drafts of notes and Skills, and the talk. Its row keeps the very bytes of each file on both sides
// (null: there was none), so that Undo gives the project back as it was, byte for byte, and Redo the same way on.
type Pack = { files: Record<string, string | null>; words: WordRow[] };
type Line = { head: Item; item: Item | null };
const PROJECT = 'project.json', rawOf = (context: Context, file: string): string | null => { const full = path.join(context.project.dir, file); return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null; };
const revs = (context: Context, now: Now): Record<string, string | null> => ({ ...basesOf(now), [PROJECT]: readFile(context.project, PROJECT)?.rev ?? null });
const headOf = (talk: Item): Item => ({ ...talk, thread: null }), itemOf = (talk: Item, run: string): Item | null => list(talk.thread).find((x) => x.runId === run && x.who !== 'me') ?? null; // the thread keeps its place among the keys
const label = (what: string, title: string): string => `${what} “${[...title].slice(0, 200).join('')}”`;
export type Applied = { run: string; title: string; draft: Draft; canvas: Canvas; print: string; project: { goal?: string; name?: string }; words: Word[]; talk: Item };
export function applyPack(context: Context, user: User, now: Now, x: Applied): void {
  const m = mark(), [, parts] = changed(partsOf(now.draft, now.canvas), partsOf(x.draft, x.canvas)), files: Together = [...filesOf(now, parts), ...(Object.keys(x.project).length ? [{ path: PROJECT, value: x.project }] : [])], was: Record<string, string | null> = Object.fromEntries(files.map((f) => [f.path, rawOf(context, f.path)]));
  const rows: WordRow[] = x.words.map((w) => ({ project: context.project.id, kind: w.kind, id: w.id, name: w.name, content: w.content, seen: 'null', begun: null, rev: mark(), by_user: user.id, at: nowIso() } as WordRow));
  saveTogether(context, user, m, [...files, { path: TALK_FILE, value: x.talk }], revs(context, now), () => {
    putWords(context, rows); const before: Pack = { files: was, words: [] }, after: Pack = { files: Object.fromEntries(files.map((f) => [f.path, rawOf(context, f.path)])), words: rows };
    add(context, user, { mark: m, sort: 'draft', label: label('applied', x.title), act: `Applied: ${x.title}`, run: x.run, before, after, talk: { before: { head: headOf(now.talk), item: itemOf(now.talk, x.run) }, after: { head: headOf(x.talk), item: itemOf(x.talk, x.run) } }, before_seen: now.seen, after_seen: seenOf(x.draft, x.canvas) });
  });
}
/** the whole of an Apply one step back or on. What came after it into the goal or a note is not written over: then nothing is done, and it is said */
function turnPack(context: Context, user: User, r: Row, back: boolean, now: Now, m: string, turn: (was: Pack) => void): void {
  const to = JSON.parse(back ? r.before : r.after) as Pack, from = JSON.parse(back ? r.after : r.before) as Pack, lines = r.talk ? JSON.parse(r.talk) as { before: Line; after: Line } : null, line = lines && (back ? lines.before : lines.after), rows = wordRows(context);
  const shut = (what: string): Refusal => no('undo_closed', `“${r.label}” cannot be ${back ? 'undone' : 'redone'}: ${what} since. Nothing was changed.`, 409, { stale: true });
  for (const w of from.words) if (rows.find((y) => y.kind === w.kind && y.id === w.id)?.rev !== w.rev) throw shut(`the ${w.kind === 'note' ? 'note' : 'Skill'} “${w.name}” was changed, approved or put away`);
  for (const w of to.words) if (rows.some((y) => y.kind === w.kind && y.id === w.id)) throw shut(`somebody began the ${w.kind === 'note' ? 'note' : 'Skill'} “${w.name}”`);
  const files: Together = [], was: Pack = { files: {}, words: from.words }, read = (x: string | null): Item => (x ? JSON.parse(x) : {});
  for (const [file, raw] of Object.entries(to.files)) {
    const is = rawOf(context, file); was.files[file] = is; if (is === from.files[file]) { files.push({ path: file, raw }); continue; }
    // something else of the same file moved on (a step was moved, the description was changed): only what the proposal wrote goes back
    const a = read(is), b = read(raw), c = read(from.files[file]);
    if (file === PROJECT) { const keys = ['name', 'goal'].filter((k) => b[k] !== c[k]); if (keys.some((k) => a[k] !== c[k])) throw shut('the goal or the name of the project was changed'); const next = { ...a }; for (const k of keys) if (k in b) next[k] = b[k]; else delete next[k]; files.push({ path: file, raw: `${JSON.stringify(next, null, 2)}\n` }); continue; }
    if (file === CANVAS_FILE) { const { places: _, ...rest } = bare(b); files.push({ path: file, value: { branches: [], groups: [], lines: [], loose: [], steps: {}, ...rest, ...(a.places ? { places: a.places } : {}) } }); continue; }
    files.push({ path: file, value: { ...bare(a), ...(file === FILES.steps ? { steps: list(b.steps), outputs: list(b.outputs) } : file === FILES.fields ? { fields: list(b.fields) } : { cases: list(b.cases) }) } });
  }
  const item = line?.item && r.run_id ? (back ? { ...line.item, state: 'undone' } : line.item) : null, thread = list(now.talk.thread), here = item !== null && thread.some((x) => x.runId === r.run_id && x.who !== 'me');
  if (line) files.push({ path: TALK_FILE, value: { ...line.head, ...('pending' in line.head ? { pending: now.talk.pending ?? null } : {}), thread: item ? thread.map((x) => (x.runId === r.run_id && x.who !== 'me' ? item : x)) : thread } });
  saveTogether(context, user, m, files, revs(context, now), () => { takeWords(context, from.words); putWords(context, to.words); turn(was); if (item && !here) turnAway(context, r.run_id!, () => item); });
}
/** what a page would see, read in the middle of a save: written() would take the save for one that was cut off */
const seenOnDisk = (context: Context): string => { const of = (f: string, k: string): any[] => list(bare(readFile(context.project, f)?.value)[k]), outputs = of(FILES.steps, 'outputs'); return seenOf({ steps: of(FILES.steps, 'steps'), fields: of(FILES.fields, 'fields'), cases: of(FILES.cases, 'cases'), ...(outputs.length ? { outputs } : {}) }, readCanvas(context).canvas); };
/** the Undo of the thread. Where that Apply is the last thing this person did it is the same step back; else it is one more change. false: it was applied before its bytes were kept, so the older way takes it back */
export function takeBack(context: Context, user: User, now: Now, run: string, title: string): boolean {
  const r = context.db.prepare('SELECT * FROM studio_edits WHERE project = ? AND run_id = ? ORDER BY id DESC LIMIT 1').get(context.project.id, run) as Row | undefined; if (!r || !('files' in JSON.parse(r.after))) return false;
  const last = rowsOf(context, context.project.id, user.id, 'done').at(-1), whole = last?.id === r.id && r.after_seen === now.seen, m = mark(), before = JSON.parse(r.before) as Pack;
  turnPack(context, user, r, true, now, m, (was) => {
    if (whole) { context.db.prepare("UPDATE studio_edits SET state = 'undone', mark = ? WHERE id = ?").run(m, r.id); return; }
    const lines = JSON.parse(r.talk!) as { before: Line }, then: Pack = { files: Object.fromEntries(Object.keys(before.files).map((f) => [f, rawOf(context, f)])), words: before.words };
    add(context, user, { mark: m, sort: 'draft', label: label('took back', title), act: `Took back: ${title}`, before: was, after: then, talk: { before: { head: headOf(now.talk), item: null }, after: { head: lines.before.head, item: null } }, before_seen: now.seen, after_seen: seenOnDisk(context) });
  });
  return true;
}
/** the same for a proposal that was applied before its bytes were kept (architect/studio.ts has written it): the last thing this person did, or one more change */
export function keepBack(context: Context, user: User, before: Now, run: string, title: string): void {
  const last = rowsOf(context, context.project.id, user.id, 'done').at(-1), after = written(context);
  if (last?.run_id === run && last.after_seen === before.seen) { context.db.prepare("UPDATE studio_edits SET state = 'undone' WHERE id = ?").run(last.id); return; }
  const [a, b] = changed(partsOf(before.draft, before.canvas), partsOf(after.draft, after.canvas));
  if (Object.keys(b).length) add(context, user, { mark: mark(), sort: 'draft', label: label('took back', title), act: `Took back: ${title}`, before: a, after: b, before_seen: before.seen, after_seen: after.seen });
}
/** the name of a proposal as the list shows it */
export const titleOf = (context: Pick<Context, 'db'>, run: string, item: Item): string => String(item.name ?? '').trim() || (keptOf(context.db, run) ? 'A change of the draft' : 'A proposal');
