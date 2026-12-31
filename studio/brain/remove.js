// Taking something away, one rule for notes, Skills, files, cases, evaluators, test files, test questions, sessions and runs:
//   a draft or an upload that nothing refers to → delete · used, or ever approved → archive, retire, disable or detach · a record → stays.
// No DOM, nothing is changed here: removalOf says what may be done and why, and names every place that refers to the thing. The dialog
// shows it before the press; the action (rmDo in brain/actions.js) asks it again and does that one thing.
import { mayEdit } from './scope.js';
import { setOf, setLatest } from '../testing/sets.js';
import { fileSets } from '../testing/fixtures.js';

export const PLACES = ['graphs', 'agents', 'notes', 'skills', 'threads', 'tests', 'runs', 'files'];
const AWAY = { brain: 'archive', skill: 'retire', file: 'archive', case: 'retire', evaluator: 'disable', testfile: 'detach', question: 'retire' };
const HOLD = { brain: ['brain', 'notes', 'sources', 'conflicts', 'against', 'changes'], skill: ['skill', 'skills'], file: ['file', 'files'] }; // the fields that hold an id without its kind
const STORE = { brain: 'brain', skill: 'skills', file: 'files' };

// does this value name the item? a reference as an object, as text (brain:id@2), as a link ([[@id]]), or an id in a field of its kind
export function names(value, kind, id, field = '') {
  if (value == null) return false;
  if (typeof value === 'string') {
    if (value === id) return (HOLD[kind] ?? []).includes(field);
    if (kind === 'brain' && value.includes(`[[@${id}]]`)) return true;
    for (let i = value.indexOf(`${kind}:${id}`); i >= 0; i = value.indexOf(`${kind}:${id}`, i + 1)) if (!/[\w-]/.test(value[i + kind.length + 1 + id.length] ?? '')) return true;
    return false;
  }
  if (Array.isArray(value)) return value.some((x) => names(x, kind, id, field));
  if (typeof value !== 'object') return false;
  if (value.id === id && (value.kind === kind || (value.kind == null && (HOLD[kind] ?? []).includes(field)))) return true;
  return Object.entries(value).some(([k, x]) => k !== 'id' && names(x, kind, id, k));
}

// every place that refers to it: { place: [{ id, name, project? }] }, only the places that do
export function refsTo(d, p, { kind, id }) {
  const out = Object.fromEntries(PLACES.map((k) => [k, []]));
  const near = (x) => (d.live ? x === p.id : d.projects?.[x]?.company === p.company); // never says a word of another workspace; in the live app an id is of one project (resources.js)
  const mine = (l) => (l ?? []).filter((x) => x.project === p.id);
  if (kind === 'case') {
    out.runs = mine(d.testRuns).filter((r) => r.pin.case.id === id).map((r) => ({ id: r.id, name: r.id }));
    const set = setOf(d, p);
    for (const r of set?.runs ?? []) if (set.versions.find((v) => v.v === (r.setV ?? 1))?.cases.some((c) => c.id === id)) out.runs.push({ id: r.id, name: r.id });
    out.tests = (d.evaluators?.[p.id] ?? []).filter((e) => e.versions.at(-1).cases?.includes(id)).map((e) => ({ id: e.id, name: e.name }));
  } else if (kind === 'evaluator') out.runs = mine(d.testRuns).filter((r) => r.pin.evaluators?.some((e) => e.id === id)).map((r) => ({ id: r.id, name: r.id }));
  else if (kind === 'testfile') {
    out.runs = mine(d.testRuns).filter((r) => r.pin.files.id === id).map((r) => ({ id: r.id, name: r.id }));
    out.tests = (setLatest(setOf(d, p))?.cases ?? []).filter((c) => c.files === id).map((c) => ({ id: c.id, name: `${c.id} ${c.name}` }));
  } else if (kind === 'question') out.runs = mine(d.asks).filter((r) => r.question === id).map((r) => ({ id: r.id, name: r.id }));
  else if (HOLD[kind]) {
    // a file is held through the slot of its project
    const slots = kind === 'file' ? Object.entries(p.files ?? {}).filter(([, f]) => f?.ref?.startsWith(`file:${id}@`)).map(([k]) => k) : [];
    for (const [gid, g] of Object.entries(d.graphs ?? {})) {
      const own = Object.values(d.projects ?? {}).find((x) => x.graph === gid);
      if (!own || !near(own.id)) continue;
      for (const n of g?.nodes ?? []) if (names(n, kind, id) || (own.id === p.id && slots.some((s) => n.file === s || n.uses?.includes(s)))) out.graphs.push({ id: n.id, name: n.name, project: own.id });
    }
    if (slots.length && !out.graphs.length) out.files.push(...slots.map((s) => ({ id: s, name: s })));
    for (const a of Object.values(d.agentLib ?? {})) if (names(a.versions, kind, id)) out.agents.push({ id: a.id, name: a.name });
    const list = (place, rows, name) => { for (const x of rows) if (!(place === 'notes' && kind === 'brain' && x.id === id) && !(place === 'skills' && kind === 'skill' && x.id === id) && names({ ...x, id: null }, kind, id)) out[place].push({ id: x.id, name: name(x) }); };
    const visible = (x) => (x.scope?.level === 'project' ? x.scope.id === p.id : x.scope?.level === 'company' ? x.scope.id === p.company : true);
    list('notes', Object.values(d.brain ?? {}).filter(visible), (x) => x.name);
    list('skills', Object.values(d.skills ?? {}).filter(visible), (x) => x.name);
    // a Skill names a file by its file name
    if (kind === 'file') { const nm = d.files?.[id]?.name; for (const s of Object.values(d.skills ?? {}).filter((x) => x.scope?.id === p.id)) if (nm && !out.skills.some((x) => x.id === s.id) && JSON.stringify([s.versions, s.draft]).includes(nm)) out.skills.push({ id: s.id, name: s.name }); }
    list('threads', Object.values(d.threads ?? {}).filter((t) => t.project === p.id && !t.deleted), (t) => t.title);
    list('tests', (d.brainQuestions?.[p.id] ?? []).filter((q) => !q.retired), (q) => q.id);
    for (const r of [...mine(d.testRuns), ...mine(d.asks), ...mine(d.agentRuns)]) if (names({ ...r, id: null }, kind, id)) out.runs.push({ id: r.id, name: r.id });
  }
  return Object.fromEntries(Object.entries(out).filter(([, l]) => l.length));
}

const thing = (d, p, { kind, id }) => (STORE[kind] ? d[STORE[kind]]?.[id] : kind === 'case' ? setLatest(setOf(d, p))?.cases.find((c) => c.id === id) : kind === 'evaluator' ? d.evaluators?.[p.id]?.find((e) => e.id === id) : kind === 'question' ? d.brainQuestions?.[p.id]?.find((q) => q.id === id) : kind === 'testfile' ? testFilesOf(d, p).find((s) => s.id === id) : (kind === 'session' || kind === 'run') ? [...(d.testRuns ?? []), ...(d.asks ?? []), ...(d.agentRuns ?? [])].find((r) => r.id === id && r.project === p.id) : null) ?? null;
export const testFilesOf = (d, p) => p.testFiles ?? fileSets[p.id] ?? [];
const roleOk = (d, p) => (p.archived ? { ok: false, why: 'br.ro.archived' } : ['owner', 'editor'].includes(p.roles?.[d.me]) ? { ok: true } : { ok: false, why: 'rm.no.role' });
// a note or Skill that was never approved, refused or handed in; a file has no draft: it is an upload
const draftOnly = (kind, it) => kind === 'file' || (!it.versions?.some((v) => v.approval || v.revoked) && !it.rejected?.length && !it.draft?.proposed);

// what: { kind, id } → { does, why, may, refs, used, name }.  does: delete · archive · retire · disable · detach · cancel · keep
export function removalOf(d, p, what) {
  const it = thing(d, p, what);
  if (!it) return { does: 'keep', why: 'gone', may: { ok: false, why: 'br.no.gone' }, refs: {}, used: 0, name: what.id };
  if (what.kind === 'run') return { does: 'keep', why: 'record', may: { ok: false, why: 'rm.no.record' }, refs: {}, used: 0, name: it.id };
  if (what.kind === 'session') return { does: 'cancel', why: 'record', may: roleOk(d, p), refs: {}, used: 0, name: it.id };
  let may = STORE[what.kind] ? mayEdit(d, it, p) : roleOk(d, p);
  if (!may.ok && may.why === 'br.ro.role') may = { ok: false, why: 'rm.no.role' };
  if (d.live && what.kind === 'case' && it.critical && may.ok) may = { ok: false, why: 'cs.no.critical' }; // the server lets no important case go without the reason
  const kept = d.live && STORE[what.kind] && it.versions?.length > 0; // what the server has is put aside, never deleted
  if (kept && what.kind === 'skill' && may.ok) may = { ok: false, why: 'sk.no.retire' };
  if (kept && what.kind === 'brain' && it.rule && may.ok) may = { ok: false, why: 'br.ro.rule' };
  const refs = refsTo(d, p, what), used = Object.values(refs).reduce((n, l) => n + l.length, 0);
  // a case an evaluator names and no run knows is still free: the evaluator's list is not a record of it
  const free = what.kind === 'case' ? !refs.runs && !p.live?.version : what.kind === 'evaluator' ? false : !used;
  const plain = STORE[what.kind] ? !kept && draftOnly(what.kind, it) : true;
  return { does: free && plain ? 'delete' : AWAY[what.kind], why: !free ? 'used' : plain ? 'free' : 'approved', may, refs, used, name: it.name ?? it.q ?? it.id };
}
