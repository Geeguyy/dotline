// What a person draws on the canvas and the draft's own shape (steps in one order, fields, outputs) has no field for: a Condition with its paths, a For each, a phase, and what a step owes.
// It is kept beside the draft in draft/canvas.json and is part of its one revision (printOf in ../architect/studio.ts): whoever saves names the revision they saw. The Architect does not read or write
// these: a proposal leaves them as they are, and one that takes away a step they stand on is not applied. Nothing here is run: a version made from the draft would leave them out, so none is made.
import type { Context } from '../context.ts';
import { readFile } from '../projectParts.ts';
import { Refusal } from '../util.ts';

type Item = Record<string, any>;
export type Path = { label: string; when?: string; to?: string; field?: string; op?: string; value?: string };
type Stop = { label: string; when?: string; field?: string; op?: string; value?: string };
export type Branch = { id: string; name: string; does: string; after: string | null; paths: Path[]; in?: Item[]; out?: Item };
export type Group = { id: string; kind: 'loop' | 'phase'; label: string; nodes: string[]; over?: string; limit?: { maxItems?: number; retries?: number }; exit?: string; onFail?: string; stop?: string | Stop; collect?: string };
export type Canvas = { branches: Branch[]; groups: Group[]; lines: { from: string; to: string; label?: string; kind?: string; input?: string }[]; loose: string[]; steps: Record<string, Item>;
  hand?: string[];                                  // the lines into these are only the ones drawn by hand: the order of the steps draws none
  places?: Record<string, { x: number; y: number }> }; // where a person put a step. It is kept here and not in the revision a proposal stands on: moving a step changes nothing of the work
type Drawn = { steps: any[]; fields: any[]; outputs?: any[] };

export const NOT_RUN = 'This draft has a Condition or a For each. Running them is not connected yet, so no test and no version can be made from it.';
const PLACE = 'draft/canvas.json', MOST = 200;
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), plain = (x: unknown): x is Item => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const no = (words: string): Refusal => new Refusal(words, 400, { code: 'canvas_invalid' });
const text = (x: unknown, most: number, what: string): string => { if (x === undefined || x === null) return ''; if (typeof x !== 'string' || [...x].length > most) throw no(`${what} is text of at most ${most} characters.`); return x.trim(); };
const count = (x: unknown, least: number, most: number, what: string): number | undefined => { if (x === undefined || x === null || x === '') return undefined; if (!Number.isInteger(x) || (x as number) < least || (x as number) > most) throw no(`${what} is a whole number from ${least} to ${most}.`); return x as number; };
const idOf = (x: unknown): string => { if (typeof x !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/.test(x)) throw no('An id on the canvas is letters, digits, - and _.'); return x; };
const only = (x: Item, keys: string[], what: string): void => { const more = Object.keys(x).find((k) => !keys.includes(k)); if (more) throw no(`${what} has no place for “${more.slice(0, 40)}”.`); };
/** without the keys that say nothing, so that the same drawing always has the same print */
const lean = <T extends Item>(x: T): T => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== '')) as T;
export const bareCanvas = (): Canvas => ({ branches: [], groups: [], lines: [], loose: [], steps: {} });
export const isBare = (c: Canvas): boolean => !c.branches.length && !c.groups.length && !c.lines.length && !c.loose.length && !Object.keys(c.steps).length && !c.hand?.length; // places say nothing of the work
const idsOf = (d: Drawn): string[] => [...d.steps.map((s, i) => String(s.id ?? `s${i + 1}`)), ...d.fields.map((f) => String(f.id)), ...(d.outputs ?? []).map((o) => String(o.id))];
/** the names the page gives rows of two lists with one id (live/map.js idsOf): a field or an output whose id an earlier list has gets a mark before it */
function markedOf(d: Drawn): string[] {
  const taken = new Set(d.steps.map((s, i) => String(s.id ?? `s${i + 1}`))), out: string[] = [];
  for (const [rows, mark] of [[d.fields, 'in'], [d.outputs ?? [], 'out']] as const) for (const x of rows) { let id = String(x.id); if (taken.has(id)) { while (taken.has(id)) id = `${mark}-${id}`; out.push(id); } taken.add(id); }
  return out;
}

const port = (x: unknown): Item => { if (!plain(x)) throw no('An input or output is a name and a type.'); only(x, ['name', 'type', 'required'], 'An input or output'); return lean({ name: text(x.name, 80, 'A name'), type: text(x.type, 40, 'A type') || 'any', required: x.required === true ? true : undefined }); };
const MORE = ['type', 'purpose', 'in', 'out', 'capability', 'evidence', 'checks', 'reads', 'who', 'approvalFor', 'onMissing', 'onFail', 'retries', 'timeoutS', 'constraints', 'instructions', 'deliver', 'language', 'executor', 'skill', 'brain', 'tools', 'checksMore', 'marks'];
const CHECK = ['id', 'v', 'text', 'critical', 'rule', 'evaluator'];
const refOf = (x: unknown): Item => { if (!plain(x)) throw no('What a step is bound to is a kind, a name and a version.'); only(x, ['kind', 'id', 'version', 'section', 'optional'], 'What a step is bound to'); return lean({ kind: text(x.kind, 20, 'A kind'), id: text(x.id, 200, 'A name'), version: x.version === null || typeof x.version === 'number' ? x.version : text(x.version, 40, 'A version'), section: text(x.section, 200, 'A section'), optional: x.optional === true ? true : undefined }); };
const refs = (x: unknown): Item[] | undefined => (x === undefined ? undefined : list(x).slice(0, 50).map(refOf));
function moreOf(x: unknown): Item {
  if (!plain(x)) throw no('What a step owes is a set of fields.'); only(x, MORE, 'A step');
  if (x.type !== undefined && !['capability', 'code', 'tool'].includes(x.type)) throw no('A step can only be marked capability, code or tool.');
  const rows = (of: unknown, keys: string[], what: string, most = 500): Item[] | undefined => (of === undefined ? undefined : list(of).slice(0, MOST).map((r) => { if (!plain(r)) throw no(`${what} is a list of rows.`); only(r, keys, what); return lean(Object.fromEntries(keys.map((k) => [k, typeof r[k] === 'boolean' || typeof r[k] === 'number' ? r[k] : text(r[k], most, what)]))); }));
  return lean({ type: x.type, purpose: text(x.purpose, 2000, 'A purpose'), in: x.in === undefined ? undefined : list(x.in).slice(0, 20).map(port), out: plain(x.out) ? port(x.out) : undefined, capability: text(x.capability, 300, 'A capability'),
    evidence: rows(x.evidence, ['id', 'name', 'type', 'required'], 'Evidence'), checks: rows(x.checks, CHECK, 'A check'), reads: x.reads === undefined ? undefined : list(x.reads).slice(0, 20).map((r) => text(r, 40, 'What a check reads')),
    who: count(x.who, 1, Number.MAX_SAFE_INTEGER, 'An approver'), approvalFor: text(x.approvalFor, 300, 'What is approved'), onMissing: text(x.onMissing, 20, 'What happens when it lacks'), onFail: text(x.onFail, 20, 'What happens when it fails'), retries: count(x.retries, 0, 10, 'Retries'),
    timeoutS: count(x.timeoutS, 0, 3600, 'A time limit'), constraints: text(x.constraints, 4000, 'What a step must keep to'), instructions: text(x.instructions, 20_000, 'An instruction'), deliver: text(x.deliver, 500, 'Where it goes'), language: text(x.language, 40, 'A language'), executor: text(x.executor, 20, 'Who does it'), skill: plain(x.skill) ? refOf(x.skill) : undefined, brain: refs(x.brain), tools: refs(x.tools), checksMore: rows(x.checksMore, CHECK, 'A check'), marks: rows(x.marks, CHECK, 'A check', 2000) });
}
const part = (x: Item): Item => ({ field: text(x.field, 80, 'A field'), op: text(x.op, 10, 'How it is compared'), value: text(x.value, 300, 'What it is compared with') });

/** the drawing as it is kept, or a refusal. What is not finished (a path without its condition, a loop without its list) is kept: the check of the design names it. What points at nothing is refused */
export function cleanCanvas(value: unknown, d: Drawn, members: number[]): Canvas {
  if (!plain(value)) throw no('A canvas is one set of fields.'); only(value, ['branches', 'groups', 'lines', 'loose', 'steps', 'hand', 'places'], 'A canvas');
  for (const k of ['branches', 'groups', 'lines', 'loose', 'hand']) if (list(value[k]).length > MOST) throw no(`At most ${MOST} of each kind.`);
  const taken = new Set([...idsOf(d), ...markedOf(d)]), own = (x: unknown): string => { const id = idOf(x); if (taken.has(id)) throw no(`Two things on the canvas have the id “${id}”.`); taken.add(id); return id; };
  const branches = list(value.branches).map((b): Branch => {
    if (!plain(b)) throw no('A Condition is a set of fields.'); only(b, ['id', 'name', 'does', 'after', 'paths', 'in', 'out'], 'A Condition');
    return lean({ id: own(b.id), name: text(b.name, 120, 'A name'), does: text(b.does, 2000, 'A purpose'), after: b.after ? idOf(b.after) : null, paths: list(b.paths).slice(0, 20).map((p): Path => { if (!plain(p)) throw no('A path is a label, its condition and where it goes.'); only(p, ['label', 'when', 'to', 'field', 'op', 'value'], 'A path'); return lean({ label: text(p.label, 80, 'A label'), when: text(p.when, 500, 'A condition'), to: p.to ? idOf(p.to) : undefined, ...part(p) }) as Path; }),
      in: b.in === undefined ? undefined : list(b.in).slice(0, 20).map(port), out: plain(b.out) ? port(b.out) : undefined }) as Branch;
  });
  const groups = list(value.groups).map((g): Group => {
    if (!plain(g)) throw no('A frame is a set of fields.'); only(g, ['id', 'kind', 'label', 'nodes', 'over', 'limit', 'exit', 'onFail', 'stop', 'collect'], 'A frame');
    if (g.kind !== 'loop' && g.kind !== 'phase') throw no('A frame is a For each or a phase.');
    const base = { id: own(g.id), kind: g.kind, label: text(g.label, 120, 'A name'), nodes: [...new Set(list(g.nodes).map(idOf))] };
    if (g.kind === 'phase') { if (['over', 'limit', 'onFail', 'stop', 'collect'].some((k) => g[k] !== undefined)) throw no('Only a For each has a list and a limit.'); return base as Group; }
    const l = plain(g.limit) ? g.limit : {}; only(l, ['maxItems', 'retries'], 'A limit');
    return lean({ ...base, over: g.over ? idOf(g.over) : undefined, limit: lean({ maxItems: count(l.maxItems, 1, 10_000, 'The most items'), retries: count(l.retries, 0, 10, 'Retries') }), exit: text(g.exit, 500, 'How it ends'), onFail: text(g.onFail, 20, 'What happens when it fails'), stop: plain(g.stop) ? (only(g.stop, ['label', 'when', 'field', 'op', 'value'], 'When it stops'), lean({ label: text(g.stop.label, 80, 'A label'), when: text(g.stop.when, 500, 'When it stops'), ...part(g.stop) })) : text(g.stop, 500, 'When it stops'), collect: text(g.collect, 200, 'What it collects') }) as Group;
  });
  const frames = new Set(groups.map((g) => g.id)), loops = new Set(groups.filter((g) => g.kind === 'loop').map((g) => g.id)), node = (id: string): string => { if (!taken.has(id) || frames.has(id)) throw no(`Nothing on the canvas has the id “${id}”.`); return id; }, any = (id: string): string => { if (!taken.has(id)) throw no(`Nothing on the canvas has the id “${id}”.`); return id; };
  for (const b of branches) { if (b.after) node(b.after); for (const p of b.paths) if (p.to) any(p.to); if (b.after === b.id || b.paths.some((p) => p.to === b.id)) throw no('A Condition cannot lead to itself.'); }
  const seen = { loop: new Set<string>(), phase: new Set<string>() };
  for (const g of groups) { if (g.over) any(g.over); for (const n of g.nodes) { if (!(g.kind === 'phase' && loops.has(n))) node(n); if (seen[g.kind].has(n)) throw no(`“${n}” stands in two frames of one kind.`); seen[g.kind].add(n); } }
  const lines = list(value.lines).map((l) => { if (!plain(l)) throw no('A line joins two steps.'); only(l, ['from', 'to', 'label', 'kind', 'input'], 'A line'); const from = any(idOf(l.from)), to = any(idOf(l.to)); if (from === to) throw no('A line joins two steps.'); if (l.kind !== undefined && l.kind !== 'data' && l.kind !== 'branch') throw no('A line is the way on, a path, or what is read beside it.'); return lean({ from, to, label: text(l.label, 80, 'A label'), kind: l.kind as string | undefined, input: text(l.input, 80, 'An input') }); });
  const loose = [...new Set(list(value.loose).map((x) => node(idOf(x))))], steps: Record<string, Item> = {};
  if (value.steps !== undefined && !plain(value.steps)) throw no('What the steps owe is a set of fields.');
  for (const [id, x] of Object.entries(value.steps ?? {})) { const m = moreOf(x); if (m.who !== undefined && !members.includes(m.who)) throw no('The approver is a person of this project.'); if (Object.keys(m).length) steps[node(idOf(id))] = m; }
  const hand = [...new Set(list(value.hand).map((x) => node(idOf(x))))], places: NonNullable<Canvas['places']> = {};
  // a place of something that is there no more says nothing, and is let go
  for (const [id, p] of Object.entries(plain(value.places) ? value.places : {})) { if (!plain(p) || ![p.x, p.y].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6)) throw no('A place is two numbers.'); if (taken.has(id)) places[id] = { x: Math.round(p.x), y: Math.round(p.y) }; }
  return { branches, groups, lines, loose, steps, ...(hand.length ? { hand } : {}), ...(Object.keys(places).length ? { places } : {}) };
}

export type KeptCanvas = { canvas: Canvas; rev: string | null };
export function readCanvas(context: Pick<Context, 'project'>): KeptCanvas {
  const f = readFile(context.project, PLACE), v = f?.value;
  if (f && !plain(v)) throw new Refusal('The canvas of this project could not be read.', 409, { code: 'canvas_unread' }); // never taken for an empty one: the next save would then lose it
  const x = (v ?? {}) as Item; return { canvas: { branches: list(x.branches), groups: list(x.groups), lines: list(x.lines), loose: list(x.loose), steps: plain(x.steps) ? x.steps : {}, ...(list(x.hand).length ? { hand: x.hand } : {}), ...(plain(x.places) && Object.keys(x.places).length ? { places: x.places } : {}) }, rev: f?.rev ?? null };
}
export const CANVAS_FILE = PLACE;
/** what a person wrote on a step for whoever does it, as it stands in the orders of that step (../publish.ts draftOf) */
export const typedOn = (c: Canvas, step: string): string => { const { instructions, constraints } = c.steps[step] ?? {}; return [instructions, constraints ? `Keep to this:\n${constraints}` : ''].filter(Boolean).join('\n\n'); };

/** the checks a person wrote in words on a Validation step: the rules of code stand in its row, these beside it. Each is read by the AI that judges (../steps/made.ts), like a rule the Architect wrote in words */
export const handRules = (c: Canvas, step: string): { rule: 'ai-reads'; text: string; critical?: true }[] => { const s = c.steps[step] ?? {}; return [...list(s.checks), ...list(s.checksMore)].flatMap((x) => { const words = String(x?.text ?? '').trim(); return words ? [{ rule: 'ai-reads' as const, text: words, ...(x.critical === true ? { critical: true as const } : {}) }] : []; }); };

/** what stands on the canvas and would point at nothing, or share its id, once the draft is `after`: each with the step and why */
const WRITTEN = 'written';
export function brokenBy(c: Canvas, before: Drawn, after: Drawn): { step: string; words: string }[] {
  if (isBare(c)) return [];
  const was = new Set(idsOf(before)), now = new Set(idsOf(after)), nameOf = (id: string): string => String([...before.steps, ...before.fields, ...(before.outputs ?? [])].find((x, i) => (x.id ?? `s${i + 1}`) === id)?.name || id), out: { step: string; words: string }[] = [];
  const holds = (id: string): string | null => { const g = c.groups.find((x) => x.nodes.includes(id) || x.over === id); if (g) return `${g.kind === 'loop' ? 'the For each' : 'the phase'} “${g.label || g.id}”`; const b = c.branches.find((x) => x.after === id || x.paths.some((p) => p.to === id)); if (b) return `the Condition “${b.name || b.id}”`; const l = c.lines.find((x) => x.from === id || x.to === id); return l ? `the line “${nameOf(l.from)}” → “${nameOf(l.to)}”` : c.steps[id] || c.loose.includes(id) || c.hand?.includes(id) ? WRITTEN : null; };
  for (const id of was) if (!now.has(id)) { const what = holds(id); if (what) out.push({ step: id, words: what === WRITTEN ? `This takes away “${nameOf(id)}”, and a person wrote on it, so a proposal cannot. The person can: choose “${nameOf(id)}” on the canvas and press Delete (Undo brings it back). Or leave it in.` : `This takes away “${nameOf(id)}”, which ${what} stands on. Take it out of there on the canvas first, or leave “${nameOf(id)}” in; then send this again.` }); }
  const drawn = new Set([...c.branches, ...c.groups].map((x) => x.id));
  for (const id of now) if (!was.has(id) && drawn.has(id)) out.push({ step: id, words: `This adds a step with the id “${id}”, which something on the canvas has.` });
  return out;
}
/** a file of the draft saved on its own: refused when a row goes that the canvas stands on */
export function mustHold(project: Context['project'], file: string, was: unknown, now: unknown): void {
  const key = file === 'draft/flow.json' ? 'steps' : file === 'draft/form.json' ? 'fields' : null; if (!key) return;
  const of = (v: unknown): Drawn => ({ steps: [], fields: [], [key]: list((v as Item)?.[key]), ...(key === 'steps' ? { outputs: list((v as Item)?.outputs) } : {}) }), broken = brokenBy(readCanvas({ project }).canvas, of(was), of(now));
  if (broken.length) throw new Refusal(broken.map((b) => b.words).join(' '), 409, { code: 'canvas_holds' });
}
/** whether a run of the draft would leave something out */
export const hasUnrun = (c: Canvas): boolean => c.branches.length > 0 || c.groups.some((g) => g.kind === 'loop');
export function mustRunWhole(context: Pick<Context, 'project'>): void { if (hasUnrun(readCanvas(context).canvas)) throw new Refusal(NOT_RUN, 409, { code: 'canvas_not_connected' }); }
