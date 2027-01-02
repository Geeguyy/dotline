// The live store: it holds what the server last said, and what was pressed here since and is on its way there. The pages are drawn from it.
// A change on the canvas is the preview's own action, done on a copy of the drawing; what comes out goes back to the server whole (live/back.js), one press after the other (live/saver.js), and only the server's answer makes it kept.
// What is kept in this browser is only how the person looks at it (theme, folded menu, the view of the canvas, words the server has not confirmed yet).
import { filesOf } from './start/skillFiles.js';
import { api, signedIn } from './live/api.js';
import { say as sayIt } from './live/english.js';
import { asOf, shape, threadId } from './live/shape.js';
import { w } from './words.js';
import { endWords, oneByOne } from './projects/many.js';
import { answerer } from './live/chooser.js';
import { comeIn } from './live/session.js';
import { watch, whyNot } from './live/closed.js';
import { checkWorkflow } from './workflow/validate.js';
import { pinRefs } from './context/refs.js';
import { toast, popIsOpen } from './ui/overlays.js';
import { paintSaved, paintWords } from './ui/saved.js';
import { url } from './router.js';
import { wfActions } from './workflow/actions.js';
import { backOf, carry } from './live/back.js';
import { AWAY, saver } from './live/saver.js';
import { youOf } from './live/parts.js';
import { tickedOf } from './live/thread.js';
import { moveCase, saveCase } from './live/cases.js';
import { removalOf } from './brain/remove.js';
import { draftsOf, layDrafts } from './live/knowledge.js';
import { drafts, keyOf } from './live/drafts.js';
import { brainActions } from './brain/actions.js';
import { toShown, target } from './brain/links.js';
import { mapLinks } from './brain/markdown.js';
import { inScope } from './brain/scope.js';
import './live/words.js';
import { readKept } from './before.js';

export const KEY = 'dotline.engineering.view.2';
export const neutral = () => ({ theme: null, menuFolded: false, list: { q: '', state: 'active', sort: 'urgency', focus: null, scroll: 0 }, menuGroups: {}, pg: { panel: true, tab: 'setup', threadsFolded: false, last: {} }, kn: {}, cv: { dir: 'lr', palette: null, views: {} }, th: {} });
const merged = (x) => { const n = neutral(); return { ...n, ...x, list: { ...n.list, ...x.list }, pg: { ...n.pg, ...x.pg }, cv: { ...n.cv, ...x.cv } }; };
const kept = () => { try { return merged(JSON.parse(readKept(KEY)) ?? {}); } catch { return neutral(); } };
// two tabs may be open: what this one did not touch is taken from what the other wrote
const touched = new Set(), mine = (k) => Object.fromEntries(Object.entries({ ...kept()[k], ...Object.fromEntries([...touched].map((id) => [id, view[k][id]])) }).filter(([id, t]) => t && (k === 'kn') === id.includes('/')));
const keep = () => { try { view.th = mine('th'); view.kn = mine('kn'); localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* storage is off: it lasts as long as the page */ } };
let person = null, view = kept(), d = null, listeners = [], busy = {}, refused = {}, leaving = {}, timer = null; // leaving: a thread whose delete is on its way to the server
// a page that cannot be drawn stops nobody else: the others are told, and the talk goes on
const emit = (change) => { for (const f of [...listeners]) try { f(change); } catch (e) { console.error('a page could not be drawn:', e); } };

export const getState = () => ({ data: d, ui: view });
export const data = () => d;
export const ui = () => view;
export const subscribe = (f) => { listeners.push(f); return () => { listeners = listeners.filter((x) => x !== f); }; };
export function setUi(patch, { silent = false } = {}) { view = { ...view, ...patch }; keep(); if (!silent) emit({ type: 'ui', patch }); }
// what stands in the composer of each thread (words, intent, what is beside them) is this browser's own; a thread nobody has written in yet lives only here
const OWN = ['draft', 'pick', 'refs', 'task', 'title', 'createdAt', 'project'];
const keepThreads = () => {
  for (const t of Object.values(d.threads)) { if (t.deleted) continue; const now = { ...Object.fromEntries(OWN.map((k) => [k, t[k]])), own: !d.projects[t.project].thread.id }; if (JSON.stringify(now) !== JSON.stringify(view.th[t.id])) { touched.add(t.id); view.th = { ...view.th, [t.id]: now }; } }
  keep();
};
/** what this browser keeps of the threads of a project is let go, but for one */
const forget = (project, but = null) => { const all = Object.entries(view.th).filter(([id, t]) => t.project === project && id !== but); if (!all.length) return; for (const [id] of all) touched.add(id); view.th = Object.fromEntries(Object.entries(view.th).filter(([id]) => !all.some(([x]) => x === id))); keep(); };
/** the one thread of a project as this browser has it: the one with unsent words first. One that was on the server and is not any more was deleted elsewhere */
function ownOf(project, there) {
  const all = Object.entries(view.th).filter(([, t]) => t.project === project && (there || t.own !== false)), one = all.find(([, t]) => t.draft?.trim()) ?? all[0];
  if (!all.some(([id, t]) => id !== one[0] && t.draft?.trim())) forget(project, one?.[0]); return one;
}
const letGo = (p) => { if (p.thread.id) { delete d.threads[p.thread.id]; p.thread = { ...p.thread, id: undefined, messages: [] }; } };
function layThreads() {
  for (const p of Object.values(d.projects)) {
    if (leaving[p.id]) letGo(p);
    const t = p.thread.id ? d.threads[p.thread.id] : null, own = ownOf(p.id, Boolean(t)), now = busy[p.id] ?? p.live.now, bad = refused[p.id];
    let th = t;
    if (own && t) { delete d.threads[t.id]; for (const r of d.agentRuns) if (r.thread === t.id) r.thread = own[0]; t.id = own[0]; d.threads[t.id] = t; p.thread.id = t.id; for (const k of ['draft', 'pick', 'refs', 'task']) if (own[1][k] != null) t[k] = own[1][k]; } else if (own) th = d.threads[own[0]] = { ...own[1], id: own[0], title: own[1].title, createdBy: d.me, updatedAt: own[1].createdAt, setup: null, attach: [], items: [], deleted: false };
    if (!th && (now || bad)) th = d.threads[threadId(p.id)] = { id: threadId(p.id), project: p.id, title: w('pg.newTitle'), createdAt: at(), createdBy: d.me, updatedAt: at(), setup: null, draft: '', attach: [], items: [], deleted: false };
    if (!th) continue;
    th.intent = th.pick ?? 'auto'; th.items = th.items.filter((i) => !i.passing); if (now?.again) { const k = th.items.findIndex((i) => i.live?.again === now.again); if (k > 0) th.items.splice(k - 1, 2); }
    // what is on its way: the words as they were sent, and a place that waits. Neither is kept anywhere; the server's own thread takes their place
    const words = now ? now.words ?? now.text : bad?.said, mine = words ? { id: 'now-me', passing: true, type: 'msg', who: now?.by ?? d.me, at: (now ?? bad).at, text: words, state: 'done', attachments: [] } : null;
    if (now || p.live.busy) th.items.push(...(mine ? [mine] : []), { id: 'now', passing: true, type: 'msg', who: 'agent', at: now?.at ?? at(), text: '', state: 'pending', live: {} });
    else if (bad && mine) th.items.push(mine, { id: 'now', passing: true, type: 'msg', who: 'agent', at: bad.at, text: '', state: 'failed', replyTo: mine.id, error: { kind: 'tool', what: 'No answer came', why: bad.words, todo: w('tk.kept') }, live: {} });
  }
}
const at = () => new Date().toISOString();
const redraw = (type = 'talk') => { layThreads(); emit({ type }); };
// the words of a note or a Skill that is being written: the server keeps them, and this browser only what the server has not confirmed yet
const written = drafts({
  send: (project, body) => api('POST', `/api/studio/projects/${encodeURIComponent(project)}/words`, body, project, { keepalive: (body.content?.length ?? 0) < 15000 }), me: () => person, mark: () => mark(),
  local: { get: (key) => view.kn[key] ?? null, all: () => ({ ...view.kn }), fresh: (key) => { view.kn = { ...view.kn, [key]: kept().kn[key] }; if (!view.kn[key]) delete view.kn[key]; }, set(key, x) { touched.add(key); view.kn = { ...view.kn, [key]: x }; if (!x) delete view.kn[key]; keep(); if (!x) touched.delete(key); } },
  changed(key) { const it = itemOf(key); if (it?.draft) { it.draft.saving = written.state(key); const el = document.getElementById('br-saved'); if (el?.dataset.key === `${it.kind}/${it.id}`) paintWords(el, it.draft.saving); } },
  away: (key) => toast(`${w('br.notSaved')}: ${AWAY}`),
  refused(key, x, e) { load().catch(() => redraw('world')).then(() => { toast(`${x ? `“${x.name}”: ` : ''}${e.message}`); }); },
});
const itemOf = (key) => { const x = d && (written.of(key.split('/')[0])[key]); return x && x.project === held.know?.project ? itemIn(x.kind, x.id) : null; };
let laid = [];
const keepWords = () => {
  const p = held?.know && openNow(); if (!p || held.know.project !== p) return;
  const was = written.of(p), now = draftsOf(d, p, was); for (const [key, x] of Object.entries(now)) if (was[key]?.content !== x.content || was[key]?.name !== x.name) written.write(key, x);
  for (const key of laid) if (!now[key]) written.drop(key); laid = Object.keys(now); // typed back to what is approved: nothing is being written
};
export const writeSilent = (f) => { f?.(d); keepThreads(); keepWords(); };
export const setList = (patch, opts) => setUi({ list: { ...view.list, ...patch } }, opts);
// Undo and Redo are the server's: the list of this person's own changes in the project that is open, with what is on its way counted in
const edits = () => { const x = rowOf(openNow()); return (x && !x.archived && x.edits) || { past: [], future: [] }; }; // an archived project takes no change, so nothing of it is taken back
export const canUndo = () => edits().past.length > 0, canRedo = () => edits().future.length > 0, undoLabel = () => edits().past.at(-1)?.label ?? '', redoLabel = () => edits().future[0]?.label ?? '', undo = () => turn('undo'), redo = () => turn('redo'), resetDemo = () => {};
export const history = (n = 8) => ({ past: edits().past.slice(-n).reverse().map((e) => e.label), future: edits().future.slice(0, n).map((e) => e.label) });

export const isBusy = (id) => Boolean(busy[id] ?? d?.projects[id]?.live.busy);
export const refusedIn = (id) => refused[id] ?? null;

// notes and Skills are read for the project that is open
const openNow = () => decodeURIComponent(/\/p\/([^/?]+)/.exec(location.hash)?.[1] ?? '') || null;
let no = 0, knows = null;
async function knowledgeOf(project) {
  const since = written.marks(), [notes, skills, words] = await Promise.all(['/api/notes', '/api/project-skills', `/api/studio/projects/${encodeURIComponent(project)}/words`].map((x) => api('GET', x, undefined, project).catch((e) => ({ refused: e.message }))));
  const bad = notes.refused ?? skills.refused ?? words.refused; if (bad) toast(`The notes or Skills of this project could not be read: ${bad}`);
  return { project, notes, skills, words: words.words ?? null, since };
}
// ---------- what the server said, and what was pressed since ----------
let held = null;
const rowOf = (id) => held?.world.projects.find((x) => x.id === id) ?? null, bare = (x) => JSON.stringify(x).replace(/"\d{4}-\d\d-\d\dT[^"]*"/g, '""').replace(/"act-[^"]*"/g, '""').replace(/"print":"[^"]*"/g, '');
function build() {
  const was = d; held.world.projects = held.world.projects.filter((x) => !left.has(x.id)); d = shape(held.world, held.ai, held.know, held.choices); d.doing = steps; layMaking(); laid = held.know ? layDrafts(d, held.know.project, written.of(held.know.project), written.state) : [];
  for (const [id, g] of Object.entries(d.graphs)) { if (was?.graphs[id]) d.graphs[id] = carry(g, was.graphs[id]); d.graphs[id].saving = saves.state(g.project); }
  d.validations = was?.validations ?? {};
  for (const [id, v] of Object.entries(d.validations)) if (!v.ids && d.projects[id] && !saves.busy(id)) v.ids = d.projects[id].live.lacks.map((r) => r.id); // pressed while a change was on its way: what the list has when it is there
  d.refusedIn = (run) => Object.values(refused).find((x) => x.run && String(x.run) === String(run))?.words ?? null; // why Apply of this one was refused
}
/** reads the newest. A project with a press on its way, or answered since the question went out, stays as this page has it. → whether anything that is shown changed */
let latest = null, owed = false;
const read = () => (latest = reading().then((x) => { owed = false; return x; }).finally(arm));
/** a question that is still out, from before a reload or in another tab, or an answer that could not be read: looked at again until it is there, also after a failure */
function arm() { clearTimeout(timer); const round = d?.projects[openNow()]?.live.tests.some((r) => r.state === 'running'); /* a round of tests ends, or comes to wait for a person, while its talk is read */ if (owed || round || d?.order.some((id) => d.projects[id].live.busy && !busy[id])) timer = setTimeout(() => quietly().catch(() => {}), 2500); }
async function reading() {
  const project = openNow(), asked = ++no, then = new Map(held?.world.projects.map((x) => [x.id, saves.no(x.id)])), [world, ai, choices, know] = await Promise.all([api('GET', '/api/studio/world'), api('GET', '/api/ai/runtime').catch((e) => ({ refused: e.message, code: e.code })), api('GET', '/api/studio/choices').catch(() => null), project && !left.has(project) ? knowledgeOf(project) : null]);
  if (asked !== no) return latest; // an answer that comes after a later question is dropped: the later one is waited for
  world.projects = world.projects.map((x) => ((saves.busy(x.id) || (then.has(x.id) && then.get(x.id) !== saves.no(x.id))) && rowOf(x.id)) || x);
  const was = d && bare(d); knows = project; held = { world, ai, choices, know: world.projects.some((x) => x.id === project) ? know : null }; view.kn = mine('kn'); if (held.know?.words) written.read(project, held.know.words, held.know.since); build();
  return was !== bare(d);
}
export async function load() { await read(); redraw('world'); }
/** the same for what nobody pressed: a form that is open (Save version, just after the page came) is not closed by it */
async function arrive() { await read(); whenQuiet(() => redraw('world')); }
/** read again without disturbing a hand at work: drawn only when something came */
async function quietly() { const was = held && bare(held); await read(); layThreads(); if (was !== bare(held)) whenQuiet(() => redraw('world')); }
/** after an answer: read until it is here */
async function fresh() { for (const ms of [0, 700, 2000]) { if (ms) await wait(ms); try { await read(); return; } catch { /* once more */ } } owed = true; arm(); }
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

// ---------- what the Architect does now, and what other tabs did ----------
const steps = {}; let looking = null;
const sayDoing = (project) => dispatchEvent(new CustomEvent('studio:doing', { detail: { project } }));
function lookOn(ms = isBusy(openNow()) ? 700 : 5000) { clearTimeout(looking); looking = setTimeout(async () => { try { await lookNow(); } catch { /* the next look asks again */ } lookOn(); }, ms); }
async function lookNow() {
  const p = openNow(); if (document.hidden) return; if (!p && d && /\/projects$/.test(location.hash)) { await quietly(); return; } /* a project may be made from outside */ if (!p || !d?.projects[p]) return;
  const x = await api('GET', `/api/studio/projects/${encodeURIComponent(p)}/doing`, undefined, p);
  if (x.busy) { steps[p] = x.events; sayDoing(p); if (!isBusy(p)) await quietly(); } else if (!busy[p]) { delete steps[p]; if (d.projects[p]?.live.busy || (x.mark && !saves.busy(p) && x.mark !== d.projects[p]?.live.mark)) await quietly(); } // mark: another program changed it over MCP
}
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dotline.studio') : null, others = () => tabs?.postMessage('talk');
if (tabs) tabs.onmessage = () => quietly().then(() => lookOn(300)).catch(() => {});

// ---------- a workflow that is being made ----------
const making = new Map(), left = new Set(), unsaved = {}; // making: a setup of this tab whose first words are on their way · left: thrown away here · unsaved: why a first draft was not saved by itself
function layMaking() { for (const p of Object.values(d.projects)) { if (d.graphs[p.graph].nodes.length) { making.delete(p.id); delete unsaved[p.id]; } else if (making.has(p.id)) p.live.setup = true; p.live.wants = making.get(p.id) ?? null; p.live.unsaved = unsaved[p.id] ?? null; } }
// a page is not drawn again under a hand that drags, a word being composed or a list that is open: it waits for them
let down = false, composing = false, waits = null;
for (const [ev, f] of [['pointerdown', () => { down = true; }], ['pointerup', () => { down = false; }], ['pointercancel', () => { down = false; }], ['compositionstart', () => { composing = true; }], ['compositionend', () => { composing = false; }]]) addEventListener(ev, f, true);
const quiet = () => !down && !composing && !popIsOpen() && !(document.activeElement?.id === 'wf-find' && document.activeElement.value);
function whenQuiet(f) { clearTimeout(waits); if (quiet()) f(); else waits = setTimeout(() => whenQuiet(f), 120); }

// ---------- one press after the other ----------
const POST = { draft: ['/api/studio/draft', 'seen'], words: ['/api/studio/about', 'words'], turn: ['/api/studio/turn', null] };
const markNow = (p) => { const g = d?.graphs[d.projects[p]?.graph], btn = document.getElementById('wf-changes'); if (!g) return; g.saving = saves.state(p); if (btn && openNow() === p) paintSaved(btn, g.saving, btn.dataset.kept); };
const forms = ['wfEdit', 'wfLoop', 'wfRename', 'editGoal', 'saveSettings'], capital = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const saves = saver({
  async post(p, it) {
    const [path, base] = POST[it.sort], r = await api('POST', path, { ...it.body, mark: it.mark, ...(base ? { base: rowOf(p)[base] } : {}) }, p), x = rowOf(p);
    if (x && base) x[base] = r[base]; if (x && r.print) x.print = r.print; return r;
  },
  tell: markNow,
  done: (p) => newest(p),
  away: (p, why) => toast(`Not saved yet: ${why}`),
  lost(p, items, e) {
    markNow(p); const words = items.filter((x) => x.sort !== 'turn'), why = words.length ? `Not saved: ${words.map((x) => `“${x.body.label}”`).join(', ')}. ${e.message}` : e.message;
    newest(p, () => {
      // the words that were typed go back into the form that sent them, on the newest draft
      for (const it of items) if (forms.includes(it.type)) dispatchEvent(new CustomEvent('studio:unsaved', { detail: { type: it.type, project: p, payload: it.payload, why: e.message, open: (wf) => { if (openNow() === p && /\/workflow/.test(location.hash) && [...d.graphs[d.projects[p].graph].nodes, ...d.graphs[d.projects[p].graph].groups].some((n) => n.id === it.payload.id)) location.hash = url.wf(d.company, p, wf); } } }));
      // a form that was left when it was sent is opened again where it stood
      for (const it of items) if (it.type === 'caseSave') { dispatchEvent(new CustomEvent('studio:unsaved', { detail: { type: it.type, project: p, payload: it.payload, why: e.message } })); if (openNow() === p && it.payload.from) location.hash = it.payload.from; }
      redraw('world'); toast(why);
    });
  },
});
/** after the last answer, or a refusal: the server's truth */
async function newest(p, then) {
  let changed; try { changed = await read(); } catch { if (!saves.busy(p)) setTimeout(() => newest(p, then), 2000); return; }
  if (then) then(); else whenQuiet(() => { if (changed) redraw('world'); else { layThreads(); markNow(p); } });
}
addEventListener('beforeunload', (e) => { if (saves.any()) { e.preventDefault(); e.returnValue = ''; } });
const mark = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
/** what was pressed, as the list of changes will have it once the server has answered */
const listed = (x, { label, act, ref }) => { const t = at(); x.edits = { ...x.edits, past: [...(x.edits?.past ?? []), { label, at: t }], future: [], lines: act ? [...(x.edits?.lines ?? []), { id: `now-${saves.no(x.id)}`, at: t, by: d.me, name: d.people[d.me].name, text: act, ref }] : x.edits?.lines ?? [] }; };
const waiting = () => ({ error: 'Undo or Redo is on its way to the server. Press again in a moment.', label: '', undo: false });

/** one action of the canvas, as the preview has it, on a copy of the drawing; the draft and the drawing it gives go to the server */
function draw(type, payload) {
  const p = payload.project, x = rowOf(p), g = d.graphs[d.projects[p]?.graph]; if (!x || !g) return { error: w('wf.no.gone'), label: '', undo: false };
  if (saves.turning(p)) return waiting();
  if (type === 'wfEdit' && Array.isArray(payload.patch?.checks)) payload = { ...payload, patch: { ...payload.patch, checks: asBefore(payload.patch.checks, g.nodes.find((n) => n.id === payload.id)?.checks ?? []) } };
  const copy = { ...d, seq: 0, activity: [], graphs: { ...d.graphs, [g.id]: structuredClone(g) } }, out = wfActions[type](copy, payload); if (out.error || out.same) return out;
  const tools = new Map((x.tools ?? []).map((t) => [t.id, t])), back = backOf({ draft: x.draft, canvas: x.canvas }, g, copy.graphs[g.id], { ...asOf(x), inputs: (t) => tools.get(t)?.ins ?? [], noteName: (id) => d.brain[id]?.name ?? null });
  if (back.lost) return { error: `The server has no place for this change yet (${back.lost}), so it was not made.`, label: '', undo: false };
  const line = copy.activity.at(-1), item = { label: out.label, act: line?.text, ref: line?.ref };
  x.draft = { ...back.draft, cases: x.draft.cases }; x.canvas = back.canvas; { const now = copy.graphs[g.id], there = new Set([...now.nodes, ...now.groups].map((n) => n.id)); x.lacks = x.lacks.filter((r) => !r.step || there.has(r.step)); } // until the server's own list comes, with its answer listed(x, item); x.edits.last = { at: at(), by: d.me, name: d.people[d.me].name };
  saves.add(p, { sort: 'draft', type, payload, mark: mark(), body: { draft: back.draft, canvas: back.canvas, ...item } });
  build(); layThreads(); emit({ type, label: out.label, undoable: true, payload, out }); return out;
}
/** a check that says what it said before is the same check: its place, its version and who runs it stay */
const asBefore = (next, had) => next.map((c) => { const text = (q) => (typeof q === 'string' ? q : q.text); return had.find((h) => text(h) === text(c) && (typeof c === 'string' || (Boolean(h.critical) === Boolean(c.critical) && (h.rule ?? '') === (c.rule ?? '')))) ?? c; });
/** the goal and the settings: they stand on the page at once, and are called changed when the server has them */
function say(type, payload, body, item, over) {
  const p = payload.project, x = rowOf(p); if (saves.turning(p)) { toast(waiting().error); return waiting(); }
  Object.assign(x, over); listed(x, item); toast(w('wf.saving'));
  saves.add(p, { sort: 'words', type, payload, mark: mark(), body: { ...body, ...item }, kept: () => toast(capital(item.label), body.owner === undefined ? { undo } : {}) });
  build(); redraw('world'); return { label: item.label, undo: false };
}
/** the test cases of the draft as one press leaves them. from: where the form stood */
function keepCases(type, payload, out) {
  const p = payload.project, x = rowOf(p); if (out.error || out.same) return { ...out, label: '', undo: false }; if (saves.turning(p)) return waiting();
  const item = { label: out.label, act: out.act, ref: { kind: 'case', id: out.id } };
  x.draft = { ...x.draft, cases: out.rows }; listed(x, item); x.edits.last = { at: at(), by: d.me, name: d.people[d.me].name };
  saves.add(p, { sort: 'draft', type, payload, mark: mark(), body: { cases: out.rows, ...item }, kept: () => toast(capital(item.label), { undo }) });
  build(); redraw('world'); return { id: out.id, label: '', undo: false };
}
function turn(what) {
  const p = openNow(), x = rowOf(p), back = what === 'undo', it = back ? x?.edits?.past.at(-1) : x?.edits?.future[0]; if (!it) return null;
  x.edits = back ? { ...x.edits, past: x.edits.past.slice(0, -1), future: [it, ...x.edits.future] } : { ...x.edits, past: [...x.edits.past, it], future: x.edits.future.slice(1) };
  saves.add(p, { sort: 'turn', mark: mark(), body: { what, label: it.label }, kept: () => toast(w(back ? 'shell.undone' : 'shell.redone', { what: it.label }), back ? { redo } : { undo }) });
  redraw('world'); return null; // it is called undone when the server has done it
}
const threadOf = (project) => Object.values(d.threads).find((x) => x.project === project && !x.deleted);
const compose = (project, text) => { const t = threadOf(project); if (t) { t.draft = text; keepThreads(); } };
/** words to the Architect. The page shows them and a place that waits at once; what comes of them is read from the server */
async function send(what, project, words, more = {}) {
  if (busy[project]) return null; busy[project] = { what, words, at: at(), again: more.again }; delete refused[project]; delete steps[project]; delete unsaved[project];
  const t = threadOf(project); if (t) { if (t.draft?.trim() === String(words).trim()) t.draft = ''; t.pick = null; keepThreads(); }
  redraw(); lookOn(250); setTimeout(others, 400);
  let bad = null, out = null; try { out = await api('POST', `/api/architect/${what}`, { words, ...more }, project); } catch (e) { bad = { what, words: e.message, code: e.code, said: words, more, at: at() }; }
  delete busy[project]; delete steps[project]; if (left.has(project)) return null;
  if (out?.applied === false) unsaved[project] = out.why ? sayIt(out.why) : ' ';
  if (bad) refused[project] = bad;
  await fresh(); const [me, no] = rowOf(project)?.thread.slice(-2) ?? [];
  if (bad && no?.type === 'failed' && String(words).endsWith(me.text) && bad.code !== 'busy') delete refused[project]; // it stands in the thread, with Retry
  else if (bad && !more.again && !threadOf(project)?.draft?.trim()) compose(project, words);
  if (d) { build(); layThreads(); } whenQuiet(() => redraw('world')); others(); return out;
}
/** one project put away or brought back by the server. → why not, or null */
async function moveOne(project, what) {
  if (saves.busy(project)) return w('settings.archive.saving', { name: d.projects[project]?.name ?? '' });
  try { await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/${what}`, {}); return null; } catch (e) { return e.message; }
}
/** several, each at its own address, one after another; one message at the end, with one Undo for all that went */
async function moveMany(projects, what) {
  const r = await oneByOne(projects.map((id) => ({ id, name: d.projects[id]?.name ?? id })), (x) => moveOne(x.id, what)), ids = r.went.map((x) => x.id);
  await load().catch(() => redraw('world')); toast(endWords(what === 'archive' ? 'many.archived' : 'many.restored', r), what === 'archive' && ids.length ? { undo: () => moveMany(ids, 'restore') } : {}); return { ...r, label: '', undo: false };
}
async function move(project, what, done) {
  const error = await moveOne(project, what);
  await load().catch(() => redraw('world')); if (error) toast(error); else done(); return { ...(error ? { error } : {}), label: '', undo: false };
}
const itemIn = (kind, id) => d[kind === 'skill' ? 'skills' : 'brain'][id] ?? null, sending = new Set();
/** the preview's own action on words nobody has approved */
function ownWords(type, x, said) {
  if (type === 'brRename' && itemIn(x.kind, x.id)?.versions.length) return { error: whyNot('br'), label: '', undo: false };
  if (held.know?.project !== x.project) return { error: w('br.live.reading'), label: '', undo: false }; // what is made before the notes are read would be lost when they come
  const name = itemIn(x.kind ?? 'brain', x.id)?.name; let out; writeSilent(() => { out = brainActions[type](d, x); }); if (out.error) return out;
  build(); layThreads(); emit({ type }); if (said) toast(w(said, { name })); return { ...out, label: '', undo: false };
}
const whoOf = (x) => (x?.by === undefined ? w('br.somebody') : d.people[x.by]?.name ?? w('br.somebody'));
/** a draft is thrown away, and Undo brings the same words back */
function letGoOf({ project, kind = 'brain', id }, said) {
  const key = keyOf(project, kind, id), was = written.of(project)[key], name = itemIn(kind, id)?.name; if (!was) return { error: w('br.no.gone'), label: '', undo: false };
  const drawn = () => { build(); layThreads(); emit({ type: 'brDiscard' }); }; written.drop(key); drawn(); toast(w(said, { name }), { undo: () => { written.back(key, was); drawn(); } }); return { label: '', undo: false };
}
/** one press the server does with a note or a Skill: done, then read again and said; or refused, and why */
async function known(project, f) { let said; try { said = await f(); } catch (e) { await load().catch(() => {}); toast(e.message); return { error: e.message, label: '', undo: false }; } await load().catch(() => {}); toast(said[0], said[1] ? { undo: said[1] } : {}); return { label: '', undo: false }; }
const DO = {
  /** nothing is made when the AI cannot be asked: the words stay on the page. A project without words needs no AI */
  async createProject({ mode, name, goal, via, prompt, skill, ai }) {
    if (via !== 'blank' && ai) { const who = answerer({ ...d, choices: await api('GET', '/api/studio/choices') }, ai); if (!who.ready) throw new Error(who.why); }
    else if (via !== 'blank') { const at = await api('POST', '/api/ai/runtime/check', { position: 'architect' }); if (at.code) throw Object.assign(new Error(at.reason), { code: at.code }); }
    // the description is one line of at most 160 characters; the goal is kept whole beside it
    const line = [...String(goal ?? '').replace(/\s+/g, ' ').trim()], about = line.length > 160 ? `${line.slice(0, 159).join('')}…` : line.join(''), made = await api('POST', '/api/projects', { name, about, goal: String(goal ?? ''), kind: mode === 'app' ? 'app' : 'workflow', from: 'draft' });
    // the choice goes with the project before anything is asked in it. Refused after all: nothing is asked, and nobody else answers
    const words = prompt || (skill ? `Build a workflow from the Skill ${skill.fileName}.` : ''), first = { ...(skill ? { skill: { files: filesOf(skill) } } : {}), create: true };
    if (via !== 'blank') making.set(made.id, words);
    if (ai) try { await api('POST', `/api/studio/projects/${encodeURIComponent(made.id)}/choice`, ai); } catch (e) { if (via === 'blank') toast(e.message); else refused[made.id] = { what: 'propose', words: e.message, code: e.code, said: words, more: first, at: at() }; await load(); return { id: made.id }; }
    await load();
    if (via !== 'blank') send('propose', made.id, words, first);
    return { id: made.id };
  },
  /** who answers in this project, from the next question on. The server looks it up in the lists of the programs, and keeps it or says why not */
  async chooseAi({ project, choice }) { try { await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/choice`, choice); } catch (e) { await load().catch(() => {}); return { error: e.message, label: '', undo: false }; } held.choices.projects[project] = choice; build(); redraw(); load().catch(() => {}); return { label: '', undo: false }; },
  propose: ({ project, words, step, skill, again }) => send('propose', project, words, { ...(again ? { again } : {}), ...(step ? { step } : {}), ...(skill ? { skill } : {}) }),
  /** the one door of the talk: the server reads from the words whether they ask, want a change or want a test */
  talk: ({ project, words, about, of, intent = 'auto' }) => send('talk', project, words, { ...(about ? { about } : {}), ...(of ? { of } : {}), intent }),
  /** the press on the card of a note (live/noteCard.js): the server writes it, or says why not. Brain is read again with it */
  async keepNote({ project, body }) { try { await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/note`, body, project); } catch (e) { await load().catch(() => {}); return { error: e.message, label: '', undo: false }; } await load().catch(() => {}); others(); return { label: '', undo: false }; },
  /** a press that was refused, or a first order that failed: the same words again, in the same project */
  retry({ project }) {
    const no = refused[project]; if (no?.said) return send(no.what, project, no.said, no.more);
    const rows = rowOf(project)?.thread ?? [], [me, lost] = rows.slice(-2); if (lost?.type !== 'failed') return null;
    return me.files?.length ? send('propose', project, me.text, { again: lost.again }) : send('talk', project, me.text, { intent: 'propose' });
  },
  /** Leave without saving: the setup and its project go, and an answer that comes later writes nothing. One that was finished a moment ago is kept, and said */
  async leaveSetup({ project }) {
    const path = `/api/studio/projects/${encodeURIComponent(project)}`; let error = null;
    for (let n = 0; n < 6; n += 1) {
      try { await api('POST', `${path}/leave`, {}, project); error = null; break; } catch (e) { error = e; if (e.code !== 'not_setup') break; }
      await read().catch(() => {}); if (rowOf(project)?.draft.steps.length) { redraw('world'); return { made: true }; }
      if (!busy[project]) break; await wait(300); // the first words have not reached the server yet
    }
    // the project was made and nothing was asked in it: it is no setup to the server, so it is put away and deleted
    if (error?.code === 'not_setup' && !busy[project]) try { await api('POST', `${path}/archive`, {}); const look = await api('GET', `${path}/delete`); await api('POST', `${path}/delete`, { name: look.name ?? d.projects[project]?.name, print: look.print }); error = null; } catch (e) { error = e; }
    if (error && error.status !== 404) { toast(error.message); return { error: error.message }; }
    left.add(project); making.delete(project); delete refused[project]; delete steps[project]; delete unsaved[project]; forget(project); await load().catch(() => { build(); redraw('world'); }); others(); return { label: '', undo: false };
  },
  /** the one press of the card (workflow/cardView.js). show: the page is drawn when the card has taken in what came of it */
  async answerCard({ project, base, answers }) {
    let out; redraw('world'); try { out = await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/answers`, { base, answers }, project); if (out.state === 'refused') out.error ??= sayIt(out.why ?? ''); } catch (e) { out = { state: 'refused', error: e.message, stale: e.code === 'answers_stale' || e.stale }; }
    await fresh(); return { ...out, show: () => { if (d) { build(); layThreads(); } redraw('world'); others(); }, label: '', undo: false };
  },
  async decide({ project, run, what, print, ticked, you }) {
    delete refused[project];
    try { await api('POST', '/api/architect/decide', { run, what, print, ticked, you }, project); } catch (e) { refused[project] = { what, run, words: e.message, code: e.code, stale: e.stale, wrong: e.wrong }; }
    await fresh(); if (d) { build(); layThreads(); } redraw('world'); others();
  },
  // ---------- the composer of a thread, and what is only looked at ----------
  pgNew({ project, id }) { d.threads[id] = { id, project, title: w('pg.newTitle'), createdAt: at(), createdBy: d.me, updatedAt: at(), setup: null, draft: '', attach: [], items: [], deleted: false, pick: null, intent: 'auto' }; keepThreads(); emit({ type: 'talk' }); return { label: '', undo: false }; },
  /** gone from the page at once. What the server has of it goes there in one write that names the revision seen; if that is refused, the thread is back with the reason */
  async pgDelete({ thread, seen }) {
    const t = d.threads[thread]; if (!t || t.deleted) return { label: '', undo: false };
    const project = t.project, p = d.projects[project], own = view.th[thread], bad = refused[project], kept = (rowOf(project)?.thread.length ?? 0) > 0, name = t.title;
    const back = () => { if (own && !threadOf(project)) { touched.add(thread); view.th = { ...view.th, [thread]: own }; keep(); } };
    if (isBusy(project)) { toast(w('pg.deleteBusy')); return { error: w('pg.deleteBusy'), label: '', undo: false }; }
    delete refused[project]; forget(project); delete d.threads[thread]; letGo(p);
    if (!kept) { redraw(); if (own?.draft?.trim() || bad) toast(w('pg.deleted', { name }), { undo: () => { back(); if (bad) refused[project] = bad; redraw(); } }); return { label: '', undo: false }; }
    leaving[project] = true; redraw(); let r, error = null;
    try { r = await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/thread`, { what: 'delete', base: seen ?? p.live.talk }); } catch (e) { error = e.message; }
    const x = rowOf(project); if (!error && x) Object.assign(x, { thread: [], talk: r.talk }); // so that no older answer on the page shows it again
    delete leaving[project]; if (error) back(); await load().catch(() => { build(); redraw(); });
    toast(error ?? w('pg.deleted', { name }), error ? {} : { undo: async () => { back(); await DO.pgRestore({ thread: r.id, project }); } }); return { ...(error ? { error } : {}), label: '', undo: false };
  },
  async pgRestore({ thread, project = d.threads[thread]?.project }) {
    let error = null; try { await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/thread`, { what: 'restore', id: thread }); } catch (e) { error = e.message; }
    await load().catch(() => redraw()); if (error) toast(error); return { ...(error ? { error } : {}), label: '', undo: false };
  },
  ctxCompose({ thread, intent, refs, task, text }) {
    const t = d.threads[thread]; if (!t) return { error: 'gone' };
    if (intent) { t.pick = intent === 'auto' ? null : intent; t.intent = intent; } if (refs) t.refs = pinRefs(d, d.projects[t.project], refs); if (text !== undefined) t.draft = text; if (task !== undefined) t.task = null;
    keepThreads(); emit({ type: 'talk' }); return { label: '', undo: false };
  },
  threadReply({ project, text }) { const t = threadOf(project); if (t) { t.draft = text; keepThreads(); } return { label: '', undo: false }; },
  pgApply: ({ thread, item }) => DO.verdict(thread, item, 'apply'), pgDeclineChange: ({ thread, item }) => DO.verdict(thread, item, 'decline'), pgUnapply: ({ thread, item }) => DO.verdict(thread, item, 'undo'),
  verdict(thread, item, what) { const t = d.threads[thread], it = t?.items.find((i) => i.id === item); if (!it) return { error: 'gone' }; DO.decide({ project: t.project, run: it.live.run, what, ...(what === 'undo' ? {} : { print: it.live.base, ticked: tickedOf(it.live.run), ...(youOf(it.live).length ? { you: youOf(it.live) } : {}) }) }); return { label: '', undo: false }; },
  /** Validate workflow: the check of the draft as it stands, by code. It is a look, so it stays in this page */
  wfValidate({ project }) { const p = d.projects[project], result = checkWorkflow(d, p); d.validations = { ...d.validations, [project]: { at: at(), by: d.me, sig: result.sig, result, ids: saves.busy(project) ? null : p.live.lacks.map((r) => r.id) } }; emit({ type: 'wfValidate' }); return { label: '', undo: false }; },
  // ---------- test cases ----------
  caseSave: (x) => { const row = rowOf(x.project); return keepCases('caseSave', { ...x, from: location.hash }, saveCase(row.draft.cases ?? [], d.projects[x.project].live.fields, x.id, x.form, at(), d.projects[x.project].live.files)); },
  // ---------- notes and Skills: what a person writes is kept by the server as a draft, and is a version with the press that approves it ----------
  brNew: (x) => ownWords('brNew', x), skNew: (x) => ownWords('skNew', x),
  brRename: (x) => ownWords('brRename', x),
  brDiscard: (x) => letGoOf(x, 'br.live.discarded'),
  brMine(x) { written.mine(keyOf(x.project, x.kind, x.id)); build(); layThreads(); emit({ type: 'brMine' }); return { label: '', undo: false }; },
  brUnlink(x) { const it = d.brain[x.id], to = d.brain[x.to]; if (!it || !to) return { error: w('br.no.gone'), label: '', undo: false }; const notes = inScope(d, d.projects[x.project]), text = mapLinks(it.draft?.content ?? it.versions.at(-1)?.content ?? '', (words) => (target(notes, words).note === to ? to.name : null)); writeSilent(() => { d.brain[x.id] = { ...it, draft: { ...(it.draft ?? {}), content: text, by: d.me, at: at(), base: it.draft ? it.draft.base : it.versions.at(-1)?.v ?? null } }; }); emit({ type: 'brUnlink' }); return { label: '', undo: false }; },
  async brApprove({ project, kind, id, change }) {
    const it = itemIn(kind, id), key = keyOf(project, kind, id), path = kind === 'skill' ? '/api/project-skills' : '/api/notes', done = { label: '', undo: false }; if (!it || sending.has(key)) return done; sending.add(key);
    try {
      // approved is what the server has: words that it does not have yet go first, and words it refused are not approved
      const bad = await written.settled(key), own = written.of(project)[key]; if (bad) { toast(bad.clash ? w('br.clash', { who: whoOf(bad.theirs) }) : `${w('br.notSaved')}: ${bad.why ?? AWAY}`); return done; }
      const text = own && (kind === 'skill' ? own.content : toShown(own.content, inScope(d, d.projects[project])));
      try {
        const r = !own ? await api('POST', `${path}/stand`, { id, what: 'approve', seen: it.seen }, project) : await api('POST', path, { ...(kind === 'skill' ? { ...(own.fresh ? {} : { id, seen: own.seen }) } : { seen: own.fresh ? null : own.seen }), name: own.name, text, why: change ?? '', approve: true, words: { id, rev: own.rev } }, project);
        if (own) written.gone(key);
        await load().catch(() => {}); if (r.id !== id && location.hash.includes(`/${encodeURIComponent(id)}`)) location.replace(location.hash.replace(`/${encodeURIComponent(id)}`, `/${encodeURIComponent(r.id)}`)); toast(w('br.live.approved', { name: it.name }));
      } catch (e) {
        // somebody made a newer version: it is shown beside the words, and the next press is on it
        await load().catch(() => {}); const now = itemIn(kind, id); if (own && e.status === 409 && e.code !== 'words_stale' && now?.versions.length) { written.write(key, { ...own, seen: now.seen, base: now.versions.at(-1).v, fresh: undefined }, 0); build(); redraw('world'); } toast(e.message);
      }
    } finally { sending.delete(key); }
    return done;
  },
  brRevoke: ({ project, kind, id, why }) => known(project, async () => { const it = itemIn(kind, id); await api('POST', `${kind === 'skill' ? '/api/project-skills' : '/api/notes'}/stand`, { id, what: 'revoke', seen: it.seen, why }, project); return [w('br.live.revoked', { name: it.name })]; }),
  brBack: ({ project, kind = 'brain', id }) => known(project, async () => { const it = itemIn(kind, id); await api('POST', '/api/deleted/restore', { entry: it.entry }, project); return [w('br.live.back', { name: it.name })]; }),
  rmDo(x) {
    const r = removalOf(d, d.projects[x.project], x); if (!r.may.ok) return { error: w(r.may.why), label: '', undo: false }; if (x.does !== r.does) return { error: w('rm.no.changed'), label: '', undo: false };
    if (x.kind === 'case') return { ...keepCases('rmDo', x, moveCase(rowOf(x.project).draft.cases, x.id, r.does)), does: r.does, label: ' ' };
    const it = ['brain', 'skill'].includes(x.kind) ? itemIn(x.kind, x.id) : null; if (!it) { const why = whyNot('ev'); return { error: why, closed: true, label: '', undo: false }; }
    if (r.does === 'delete') { letGoOf(x, 'br.live.deleted'); return { does: 'delete', label: ' ', undo: false }; }
    known(x.project, async () => { await api('POST', `/api/project-files/${encodeURIComponent(x.project)}/remove`, { path: `brain/${it.name}.md`, base: it.rev }, x.project); return [w('br.live.archived', { name: it.name }), () => DO.brBack(x)]; }); return { does: r.does, label: ' ', undo: false };
  },
  rmBack(x) {
    if (x.kind === 'case') return keepCases('rmBack', x, moveCase(rowOf(x.project).draft.cases ?? [], x.id, 'back'));
    if (x.kind === 'brain') return DO.brBack(x);
    const why = whyNot('ev'); return { error: why, closed: true, label: '', undo: false };
  },
  /** what the Architect said and nobody wants: one press, and one step of Undo */
  lackAside: ({ project, row }) => { const what = row.what ?? row.name; return say('lackAside', { project, id: row.id }, { aside: row.id }, { label: w('lk.asideLabel', { what }), act: w('lk.asideAct', { what }) }, { lacks: rowOf(project).lacks.filter((r) => r.id !== row.id) }); },
  editGoal: ({ project, goal }) => say('editGoal', { project, goal }, { goal }, { label: w('undo.goal'), act: w('act.goal'), ref: { kind: 'goal' } }, { goal }),
  saveSettings({ project, name, description, owner }) {
    const x = rowOf(project), body = { ...(name !== x.name ? { name } : {}), ...(description !== x.about ? { about: description } : {}), ...(owner !== x.owner ? { owner } : {}) }, what = [['name', 'name'], ['about', 'description'], ['owner', 'owner']].filter(([k]) => k in body).map(([, k]) => w(`settings.f.${k}`).toLowerCase());
    if (!what.length) { redraw('world'); return { same: true, label: '', undo: false }; }
    return say('saveSettings', { project, name, description, owner }, body, { label: w('undo.settings'), act: w('act.settings', { what: what.join(', ') }), ref: { kind: 'settings' } }, { name, about: description });
  },
  // ---------- put away, brought back, gone: each is done when the server has done it ----------
  archive: ({ project }) => move(project, 'archive', () => toast(w('settings.archive.done', { name: d.projects[project]?.name ?? '' }), { undo: () => DO.restore({ project }) })),
  restore: ({ project }) => move(project, 'restore', () => toast(w('settings.archive.restored', { name: d.projects[project]?.name ?? '' }))),
  archiveMany: ({ projects }) => moveMany(projects, 'archive'), restoreMany: ({ projects }) => moveMany(projects, 'restore'),
  /** what the server says of each: its numbers and its print, or why it cannot go */
  deleteLooks: ({ projects }) => Promise.all(projects.map((id) => api('GET', `/api/studio/projects/${encodeURIComponent(id)}/delete`).then((x) => ({ ...x, project: id }), (e) => ({ project: id, name: d.projects[id]?.name ?? id, why: e.message })))),
  /** each with the name and the print that were seen, one after another. One that is refused stays, and the next is tried */
  async deleteMany({ looks }) {
    let left = false;
    const r = await oneByOne(looks, async (x) => { try { const y = await api('POST', `/api/studio/projects/${encodeURIComponent(x.project)}/delete`, { name: x.name, print: x.print }); left ||= Boolean(y.left); forget(x.project); delete refused[x.project]; return null; } catch (e) { return e.message; } });
    await load().catch(() => {}); if (!r.stayed.length) toast(endWords('many.deleted', r)); return { ...r, left, label: '', undo: false };
  },
  async deleteLook({ project }) { try { return await api('GET', `/api/studio/projects/${encodeURIComponent(project)}/delete`); } catch (e) { toast(e.message); return { error: e.message }; } },
  async deleteForever({ project, name, print }) {
    let r; try { r = await api('POST', `/api/studio/projects/${encodeURIComponent(project)}/delete`, { name, print }); } catch (e) { return { error: e.message, look: e.look }; }
    forget(project); // words that were never sent stood in this browser alone
    delete refused[project]; await load().catch(() => {}); toast(w(r.left ? 'del.left' : 'del.done', { name: r.name })); return { label: '', undo: false };
  },
  rememberCompany: () => ({ label: '', undo: false }), pgInterrupted: () => ({ label: '', undo: false }), wfRunInterrupted: () => ({ label: '', undo: false }),
};
const EDITS = ['wfInsert', 'wfAdd', 'wfConnect', 'wfReconnect', 'wfDisconnect', 'wfMove', 'wfSetLoop', 'wfDelete', 'wfPaste', 'wfDuplicate', 'wfEdit', 'wfLoop', 'wfReplaceRef', 'wfRename', 'wfTidy'];
/** the presses the server does. Any other changes nothing and says so */
export function dispatch(type, payload = {}) {
  if (DO[type]) return DO[type](payload);
  if (EDITS.includes(type)) { const out = draw(type, payload); if (out.error && ['wfDelete', 'wfTidy', 'wfRename', 'wfDisconnect'].includes(type)) toast(out.error); return out; }
  const why = whyNot(type); toast(why); return { error: why, closed: true, label: '', undo: false };
}

// ---------- the first answer: nothing is drawn before the server has said who is here ----------
person = (await comeIn(document.getElementById('main'))).id; signedIn(person);
for (let first = true; !d;) { try { await load(); } catch (e) { const { waitForPress } = await import('./live/session.js'); await waitForPress(document.getElementById('main'), e.message, first); first = false; } }
// words typed a moment ago do not wait for the last key when the page is left
for (const [on, ev] of [[window, 'pagehide'], [window, 'hashchange'], [document, 'visibilitychange']]) on.addEventListener(ev, () => written.flush());
written.resume((p) => Boolean(rowOf(p)));
addEventListener('hashchange', () => { const p = openNow(); if (p && p !== knows) arrive().catch(() => {}); lookOn(400); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { quietly().catch(() => {}); lookOn(300); } });
addEventListener('studio:again', () => { load().catch(() => redraw('world')); }); // Retry of a page that could not be drawn
lookOn();
addEventListener('studio:load', () => { arrive().catch(() => {}); }); // a round of tests moved (live/tests.js)
watch(() => { const id = /\/p\/([^/]+)/.exec(location.hash)?.[1]; return Boolean(threadOf(id)?.items.length); });
