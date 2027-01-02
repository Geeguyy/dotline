// Saved versions of a workflow: Save version keeps the applied draft exactly as it is, as V1, V2 …; it is read, compared, run and brought back from here, and never changed. A saved version is no release: nothing outside
// Engineering reads this table, and nothing here approves or turns on anything. The pages and the Engineering tools of MCP (capability/engineer.ts) call the same functions.
import { choiceOf } from '../ai/choice.ts';
import { withSilent } from '../capability/fixes.ts';
import type { Blocker } from '../steps/bindings.ts';
import { keep, openRun } from '../appAgents/trace.ts';
import { layOps, reqsOf, type Draft } from '../architect/change.ts';
import { toolsHere, wantedOf, wantedTool } from '../architect/draft.ts';
import { writeTalk, written } from '../architect/studio.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { draftOf } from '../publish.ts';
import { nowIso, Refusal } from '../util.ts';
import type { Version } from '../versions.ts';
import type { Canvas } from './canvas.ts';
import { seenAs } from '../clientName.ts';

type Item = Record<string, any>;
/** one thing a draft lacks. A version kept before the codes came along has none */
export type LackRow = { step: string | null; words: string; code?: string; field?: string };
export const lackRow = (l: { step?: string | null; words: string; code?: string; field?: string }): LackRow => ({ step: l.step ?? null, words: l.words, code: l.code ?? 'cannot-run', ...(l.field ? { field: l.field } : {}) });
type Held = { draft: Draft; canvas: Canvas; requirements: Item | null; version: Version; lacks: LackRow[]; pieces: { ref: string; name: string; print: string }[]; choice: string | null };
type Row = { project: string; n: number; at: string; by_user: number; via: string | null; note: string; revision: string; print: string; held: string };
export type Side = number | 'draft';
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const no = (code: string, words: string, status = 409, more: Item = {}) => new Refusal(words, status, { code, ...more });
export const WORDS = {
  gone: 'This project has no such saved version.', empty: 'There is no workflow to save yet.', stale: 'The draft changed since this page read it, so no version was saved. Look at the draft as it is now first.',
  graph: 'This draft has steps or inputs that do not hold together, so no version was saved. Mend them first.', note: 'Say in a few words what this version is.', open: 'Another proposal waits for a decision. Apply or decline it first.', busy: 'The agent is working on this project. Wait for its answer.',
};
const rowsOf = ({ db, project }: Pick<Context, 'db' | 'project'>): Row[] => db.prepare('SELECT * FROM studio_versions WHERE project = ? ORDER BY n DESC').all(project.id) as Row[];
const nameOf = ({ db }: Pick<Context, 'db'>, id: number): string => (db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? '';
const lean = (context: Pick<Context, 'db'>, r: Row) => ({ n: r.n, name: `V${r.n}`, at: r.at, by: nameOf(context, r.by_user), via: seenAs(r.via), note: r.note, revision: r.revision, print: r.print });
const rowAt = (context: Pick<Context, 'db' | 'project'>, n: unknown): Row => { const r = context.db.prepare('SELECT * FROM studio_versions WHERE project = ? AND n = ?').get(context.project.id, Number(n) || 0) as Row | undefined; if (!r) throw no('version_gone', WORDS.gone, 404); return r; };
export const heldAt = (context: Pick<Context, 'db' | 'project'>, n: unknown) => { const r = rowAt(context, n); return { ...lean(context, r), held: JSON.parse(r.held) as Held }; };
/** the saved version that is exactly this snapshot, or null. The oldest one: a later one of the same content is not made */
export const versionLike = (context: Pick<Context, 'db' | 'project'>, x: { revision: string; print: string }): number | null => (context.db.prepare('SELECT MIN(n) AS n FROM studio_versions WHERE project = ? AND revision = ? AND print = ?').get(context.project.id, x.revision, x.print) as { n: number | null }).n;
const printNow = (context: Context): string => { try { return draftOf(context).version.print ?? ''; } catch { return ''; } };
/** what the pages show: every saved version, the newest first, and how the draft stands to them */
export function versionsSeen(context: Context) {
  const rows = rowsOf(context); if (!rows.length) return { list: [], now: null, from: null };
  const w = written(context), now = versionLike(context, { revision: w.print, print: printNow(context) });
  return { list: rows.map((r) => lean(context, r)), now, from: now ?? (w.talk.from && rows.some((r) => r.n === w.talk.from) ? w.talk.from as number : rows[0].n) };
}
const toolsOf = (context: Context, talk: Item) => [...toolsHere(context), ...wantedOf(talk.wanted).map(wantedTool)];
/** what does not hold together in a draft. Something that is only missing (a connection, a tool to make, an approver) is no fault of the graph */
export const faultsOf = (context: Context, draft: Draft, talk: Item, requirements: unknown = talk.requirements) => { const tools = toolsOf(context, talk), all = withSilent(layOps(draft, [], { tools, requirements: reqsOf(requirements) }).blockers, draft, tools) as Blocker[], soft = (b: { code: string; for?: string }) => b.for === 'person' || /tool|capability|connector/.test(b.code); return { wrong: all.filter((b) => !soft(b)), lacks: all.filter(soft) }; };

export function saveVersion(context: Context, user: User, body: Item, via: string | null = null) {
  const now = written(context), note = typeof body.note === 'string' ? body.note.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (!note) throw no('no_words', WORDS.note, 400); if (!now.draft.steps.length) throw no('no_draft', WORDS.empty);
  if (body.base !== now.print && body.base !== now.seen) throw no('draft_stale', WORDS.stale, 409, { stale: true });
  const { wrong } = faultsOf(context, now.draft, now.talk); if (wrong.length) throw no('draft_wrong', WORDS.graph, 409, { wrong: wrong.map((b) => ({ step: b.step, field: b.field, code: b.code, words: b.words })) });
  const d = draftOf(context), print = d.version.print ?? '', newest = rowsOf(context)[0], lacks = d.lacks.map(lackRow);
  if (newest && newest.revision === now.print && newest.print === print) return { ...lean(context, newest), same: true, lacks };
  const held: Held = { draft: now.draft, canvas: now.canvas, requirements: now.talk.requirements ?? null, version: d.version, lacks, pieces: d.pieces, choice: choiceOf(context.db, context.project.id, user.id) as string | null }, n = (newest?.n ?? 0) + 1;
  context.db.prepare('INSERT INTO studio_versions (project, n, at, by_user, via, note, revision, print, held) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(context.project.id, n, nowIso(), user.id, via, note, now.print, print, JSON.stringify(held));
  record(context.db, user, 'studio.version', context.project.id, { version: `V${n}`, revision: now.print, ...(via ? { via } : {}) });
  return { ...lean(context, rowAt(context, n)), same: false, lacks };
}
/** one version whole, to look at */
export function versionAt(context: Context, n: unknown) { const { held, ...v } = heldAt(context, n); return { ...v, draft: held.draft, canvas: held.canvas, lacks: held.lacks, pieces: held.pieces }; }

// ---------- what differs ----------
const sideOf = (context: Context, s: unknown): { name: string; draft: Draft; canvas: Canvas } => { if (s === 'draft' || s === undefined) { const w = written(context); return { name: 'Draft', draft: w.draft, canvas: w.canvas }; } const { held, name } = heldAt(context, String(s).replace(/^v/i, '')); return { name, draft: held.draft, canvas: held.canvas }; };
const linesOf = (d: Draft, c: Canvas): string[] => { const src = (x: unknown) => /^(answer|field|fact|file):(.+)$/.exec(String(x ?? ''))?.[2]; return [...new Set([
  ...d.steps.flatMap((s) => [s.from, ...Object.values(s.with ?? {})].flatMap((x) => { const from = src(x); return from ? [`${from} → ${s.id}`] : []; })), ...list(d.outputs).flatMap((o) => { const from = src(o.from); return from ? [`${from} → ${o.id}`] : []; }),
  ...c.lines.map((l) => `${l.from} → ${l.to}`), ...c.branches.flatMap((b) => b.paths.flatMap((p) => (p.to ? [`${b.id} → ${p.to}`] : [])))])]; };
/** nothing said and an empty list are the same; thai is the Thai reading of the words beside it, no change of its own */
const some = (v: unknown): unknown => (v === undefined || v === '' || (Array.isArray(v) && !v.length) ? null : v);
function rowsDiffer(a: Item[], b: Item[], ca: Item = {}, cb: Item = {}) {
  const was = new Map(a.map((x) => [x.id, x])), is = new Map(b.map((x) => [x.id, x])), lean1 = (x: Item) => ({ id: x.id, name: x.name ?? x.id });
  const fields = (x: Item, y: Item) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => !['id', 'at', 'thai'].includes(k) && !same(some(x[k]), some(y[k]))).map((k) => ({ field: k, was: x[k] ?? null, now: y[k] ?? null }));
  return { added: b.filter((x) => !was.has(x.id)).map(lean1), removed: a.filter((x) => !is.has(x.id)).map(lean1), changed: b.flatMap((y) => { const x = was.get(y.id); if (!x) return []; const f = [...fields(x, y), ...fields(ca[y.id] ?? {}, cb[y.id] ?? {})]; return f.length ? [{ ...lean1(y), fields: f }] : []; }) };
}
export function differ(a: { draft: Draft; canvas: Canvas }, b: { draft: Draft; canvas: Canvas }) {
  const la = linesOf(a.draft, a.canvas), lb = linesOf(b.draft, b.canvas), ids = (d: Draft, o: Draft) => d.steps.map((s) => s.id).filter((x) => o.steps.some((s) => s.id === x));
  const out = { steps: rowsDiffer(a.draft.steps, b.draft.steps, a.canvas.steps, b.canvas.steps), inputs: rowsDiffer(a.draft.fields, b.draft.fields), outputs: rowsDiffer(list(a.draft.outputs), list(b.draft.outputs)), cases: rowsDiffer(a.draft.cases, b.draft.cases),
    conditions: rowsDiffer([...a.canvas.branches, ...a.canvas.groups].map((x) => ({ ...x, name: (x as Item).name ?? (x as Item).label })), [...b.canvas.branches, ...b.canvas.groups].map((x) => ({ ...x, name: (x as Item).name ?? (x as Item).label }))), edges: { added: lb.filter((x) => !la.includes(x)), removed: la.filter((x) => !lb.includes(x)) }, order: !same(ids(a.draft, b.draft), ids(b.draft, a.draft)) };
  const total = [out.steps, out.inputs, out.outputs, out.cases, out.conditions].reduce((n, x) => n + x.added.length + x.removed.length + x.changed.length, 0) + out.edges.added.length + out.edges.removed.length + (out.order ? 1 : 0);
  return { ...out, total };
}
export function diffOf(context: Context, from: unknown, to: unknown) { const a = sideOf(context, from), b = sideOf(context, to); return { from: a.name, to: b.name, ...differ(a, b) }; }

// ---------- a whole draft as a proposal ----------
/** One proposal that puts a whole draft in the place of the one there is, in the same thread, with the same two sides and the same Apply as one the Architect made. ops: operations in the Architect's own form instead of the whole */
export function putProposal(context: Context, user: User, x: { words: string; say: string; title: string; via?: string | null; whole?: { draft: Draft; canvas: Canvas }; ops?: unknown[]; wanted?: Item[]; places?: Item; from?: number }) {
  const now = written(context), open = list(now.talk.thread).some((y) => y.kind === 'change' && y.state === 'open' && y.print === now.print); if (open) throw no('proposal_open', WORDS.open);
  const requirements = reqsOf(now.talk.requirements), run = openRun(context.db, { place: 'studio', company: context.project.company, project: context.project.id, by: user.id, agent: 'architect', version: 0, team: null, set: null, evidence: 'recorded' });
  run.finish('done');
  const laid = x.ops ? layOps(now.draft, x.ops, { tools: [...toolsOf(context, now.talk), ...wantedOf(x.wanted).map(wantedTool)], requirements }) : null, at = nowIso();
  keep(context.db, run.id, { print: now.print, before: now.draft, canvas: now.canvas, requirements, wanted: wantedOf(x.wanted), outside: x.via ?? 'app', ...(x.whole ? { whole: x.whole, ops: [] } : { ops: x.ops }), ...(x.places ? { places: x.places } : {}) });
  const item = { at, who: 'agent', kind: 'change', runId: run.id, print: now.print, result: 'change', name: x.title, say: x.say, questions: [], cannot: [], wanted: wantedOf(x.wanted), rows: laid?.rows ?? [], lacks: laid?.lacks ?? [], fromFailure: false, state: 'open', mode: 'outside', model: null, via: x.via ?? null, ...(x.from ? { from: x.from } : {}) };
  writeTalk(context, user, now, { ...now.talk, thread: [...list(now.talk.thread), { at, who: 'me', text: x.words, by: user.displayName, ...(x.via ? { via: x.via } : {}) }, item] });
  return { run: run.id, print: now.print };
}
/** bring a saved version back: a proposal of the whole of it. The version itself and every run stay as they are */
export function restoreVersion(context: Context, user: User, body: Item, via: string | null = null) {
  const now = written(context), { held, name, n, revision } = heldAt(context, body.version); if (body.base !== now.print && body.base !== now.seen) throw no('draft_stale', WORDS.stale, 409, { stale: true });
  if (revision === now.print) throw no('version_same', `The draft is ${name} already.`);
  return { ...putProposal(context, user, { words: `Restore ${name}`, say: `Puts the workflow back as it was in ${name}. Every saved version and every run stays.`, title: `Restore ${name}`, via, whole: { draft: held.draft, canvas: held.canvas }, from: n }), version: n };
}
