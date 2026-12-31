// Project Brain: the notebook, and its links as a graph. Asking is the agent's (Agent Playground), testing what is found is Testing's.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, aiBtn } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { go, url, parseItem } from '../router.js';
import { w } from '../words.js';
import '../words.remember.js';
import { dispatch } from '../store.js';
import { ago, dayTime } from '../ui/format.js';
import { openAgent } from '../context/open.js';
import { parseRef } from '../resources.js';
import { inScope, restrictedIn, look, mayEdit } from './scope.js';
import { filterNotes } from './search.js';
import { graphRows, shown, place, RELS } from './graph.js';
import { graphView } from './view.js';
import { currentOf, updatedOf } from './versions.js';
import { shell, act, redraw, stateMark, typeWord, maker, readText } from './parts.js';
import { itemMiddle, itemSide, kvRow } from './item.js';
import { saidOf } from '../workflow/fill.js';

const TABS = [['notes', ''], ['graph', 'graph']];
const TYPES = ['decision', 'constraint', 'lesson', 'note', 'fact', 'knowledge'];
const mem = {}; // per project: the filters (memory only)
const of = (p) => (mem[p.id] ??= { q: '', type: '', tag: '', state: '', g: { type: '', tag: '', state: '', rel: '' }, places: {} });
const pick = (id, label, value, all, options, on) => h('select', { class: 'select', id, 'aria-label': label, onChange: (e) => { on(e.target.value); redraw(); } }, h('option', { value: '' }, all), options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const tagsOf = (notes) => [...new Set(notes.flatMap((n) => n.tags ?? []))].sort();
const STATES = ['approved', 'proposed', 'draft', 'rejected', 'revoked', 'archived'];

export function renderBrain(ctx) {
  const { route, d, p } = ctx, segs = (route.sub ?? '').split('/').filter(Boolean), m = of(p);
  if (['ask', 'questions'].includes(segs[0])) return moved(ctx, segs);
  const notes = inScope(d, p), page = segs[0] ?? 'notes';
  const on = page === 'graph' ? 'graph' : 'notes';
  const file = h('input', { type: 'file', accept: '.md,.markdown,text/markdown', hidden: true, id: 'br-file', onChange: (e) => importNote(ctx, e.target.files[0]) });
  const actions = maker(d, p) ? [d.live ? null : [btn(w('br.import'), { icon: 'upload', id: 'br-import', onClick: () => file.click() }), file], h('a', { class: 'btn primary', id: 'br-new', href: url.page(route.company, p.id, 'brain', 'new') }, icon('plus', 's16'), w('br.new'))] : null;
  const body = on === 'graph' ? graphPage(ctx, segs, notes, m) : notebook(ctx, segs, notes, m);
  const n = notes.filter((x) => x.draft?.proposed).length, r = restrictedIn(d, p).length;
  const el = shell(ctx, { page: 'brain', title: w('menu.brain'), tabs: TABS, on, note: [w('br.count', { n: notes.filter((x) => currentOf(x)).length }), n ? ` · ${w('br.countProposed', { n })}` : '', r ? ` · ${w('br.countRestricted', { n: r })}` : ''].join(''), actions, body });
  if (['note', 'new'].includes(page) || segs[1]) el.classList.add('deep');
  const at = page === 'note' ? parseItem(segs.slice(1)) : null;
  if (at?.line) queueMicrotask(() => el.querySelector('.md-here')?.scrollIntoView({ block: 'center' }));
  return el;
}

// the two pages that moved: an old address leads on, and Back does not come through here again
function moved(ctx, [page, id]) {
  const { p, route } = ctx;
  queueMicrotask(() => {
    if (page === 'questions') return go(url.page(route.company, p.id, 'testing', 'knowledge'), { replace: true });
    if (id) return go(url.page(route.company, p.id, 'runs', id), { replace: true });
    go(url.page(route.company, p.id, 'brain'), { replace: true });
    openAgent(ctx, { intent: 'ask', refs: [{ kind: 'brain', id: '*' }], place: 'page' });
  });
  return h('div', { class: 'page' });
}

async function importNote(ctx, f) {
  if (!f) return;
  const text = await readText(f);
  if (text == null || !/\.(md|markdown|txt)$/i.test(f.name) || text.includes('\u0000')) return toast(w('sk.no.notText'));
  const title = /^#\s+(.+)$/m.exec(text)?.[1].replace(/[[\]]/g, '').trim() || f.name.replace(/\.[^.]+$/, '');
  const out = act('brNew', { project: ctx.p.id, name: title, content: text, source: { kind: 'file', file: f.name, by: ctx.d.me, at: new Date().toISOString() } });
  if (!out.error) go(url.item(ctx.route.company, ctx.p.id, { kind: 'brain', id: out.id }));
}

// ---------- the notebook ----------
const when = (n) => updatedOf(n)?.at ?? '';
function notebook(ctx, segs, notes, m) {
  const { d, p, route } = ctx, x = segs[0] === 'note' ? parseItem(segs.slice(1)) : null;
  const hits = filterNotes(notes, m), found = m.q ? hits : [...hits].sort((a, b) => when(b.item).localeCompare(when(a.item)) || a.item.name.localeCompare(b.item.name));
  // nothing chosen in the address: the newest note that is still in use
  const at = x ? notes.find((n) => n.id === x.id) : segs[0] === 'new' ? null : (found.find((f) => f.item.status !== 'archived') ?? found[0])?.item ?? null;
  const line = ({ item: n, at: hit }) => h('a', { class: 'rn br-n', href: url.item(route.company, p.id, n, { line: m.q ? hit?.line : null }), 'data-note': n.id, 'aria-current': at?.id === n.id ? 'true' : null, title: [`${n.name}. ${typeWord(n)}`, when(n) ? `${w('br.f.updated').toLowerCase()} ${dayTime(when(n))}` : ''].filter(Boolean).join(', ') },
    h('span', { class: 'rn-t' }, h('b', null, n.name), n.draft?.proposed ? stateMark('proposed') : n.status === 'approved' ? h('span', { class: 'st ok', role: 'img', 'aria-label': w('br.state.approved'), title: w('br.state.approved') }, icon('ok', 's16')) : stateMark(n.status)), m.q && hit ? h('span', { class: 'rn-m br-hit' }, hit.text) : null);
  const list = h('section', { class: 'tst-list', 'aria-label': w('brain.t.notes') },
    h('div', { class: 'tst-filter' }, h('input', { class: 'input sm', type: 'search', id: 'br-q', placeholder: w('br.find'), 'aria-label': w('br.find'), value: m.q, onInput: (e) => { m.q = e.target.value; redraw(); } }),
      h('div', { class: 'three' }, pick('br-f-type', w('br.f.type'), m.type, w('br.all.type'), TYPES.map((t) => [t, w(`br.type.${t}`)]), (v) => { m.type = v; }), pick('br-f-tag', w('br.f.tag'), m.tag, w('br.all.tag'), tagsOf(notes).map((t) => [t, t]), (v) => { m.tag = v; }), pick('br-f-state', w('br.f.state'), m.state, w('br.all.state'), STATES.map((s) => [s, w(`br.state.${s}`)]), (v) => { m.state = v; }))),
    h('div', { class: 'tst-scroll', 'data-scroll': 'list', id: 'br-list' }, found.length ? found.map(line) : h('p', { class: 'pad small muted', id: 'br-nomatch' }, w(notes.length ? 'br.noMatch' : d.live ? 'bn.none' : 'br.noNotes'))));
  const none = () => h('aside', { class: 'tst-side' });
  let mid, side;
  if (segs[0] === 'new') { mid = newNote(ctx, segs[1]); side = none(); }
  else if (!x && !at) { mid = first(ctx, notes); side = none(); }
  else if (!at) { mid = h('section', { class: 'tst-one tst-trace' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, w(look(d, p, { kind: 'brain', id: x.id }).state === 'restricted' ? 'br.link.restricted' : 'br.gone')), h('p', { class: 'small muted' }, w('br.goneWhy')))); side = none(); }
  else {
    const y = x ?? parseItem([at.id]), v = currentOf(at);
    mid = itemMiddle(ctx, at, y, { also: aiBtn(w('br.askThis'), { kind: 'sm', id: 'br-ask', onClick: (e) => openAgent(ctx, { intent: 'ask', refs: [{ kind: 'brain', id: at.id, ...(y.version ?? v?.v ? { version: String(y.version ?? v.v) } : {}) }], anchor: e.currentTarget }) }) });
    side = itemSide(ctx, at, y, { top: noteFacts(ctx, at, notes, y) });
  }
  return h('div', { class: 'tst-runs br-three' }, list, mid, side);
}
// plain facts while reading; while the note is edited they are the fields that change it
function noteFacts(ctx, it, notes, x) {
  const { d, p } = ctx, own = x.edit && mayEdit(d, it, p).ok, may = own && it.type !== 'knowledge';
  return [kvRow(w('br.f.type'), may ? h('select', { class: 'select sm', id: 'br-type', 'aria-label': w('br.f.type'), onChange: (e) => act('brSet', { project: p.id, id: it.id, type: e.target.value }) }, TYPES.filter((t) => t !== 'knowledge').map((t) => h('option', { value: t, selected: t === it.type }, w(`br.type.${t}`)))) : typeWord(it)),
    kvRow(w('br.f.tags'), own ? h('input', { class: 'input sm', id: 'br-tags', list: 'br-tag-list', 'aria-label': w('br.f.tags'), placeholder: w('br.f.tagsHint'), value: (it.tags ?? []).join(', '), onChange: (e) => act('brSet', { project: p.id, id: it.id, tags: e.target.value.split(',') }) }) : (it.tags ?? []).join(', ') || '—'), h('datalist', { id: 'br-tag-list' }, tagsOf(notes).map((t) => h('option', { value: t })))];
}
// no note to open: what this place is for, or that the filters leave nothing
function first(ctx, notes) {
  const { d, p, route } = ctx, own = maker(d, p);
  const tell = (e) => { const id = openAgent(ctx, { anchor: e.currentTarget }); dispatch('ctxCompose', { thread: id, text: w('bn.start') }); setTimeout(() => { const el = document.getElementById('ad-input') ?? document.getElementById('pg-input'); el?.focus({ preventScroll: true }); el?.setSelectionRange(el.value.length, el.value.length); }, 80); };
  return h('section', { class: 'tst-one tst-trace br-first' }, h('div', { class: 'tst-scroll pad' }, h('h2', { tabindex: '-1' }, w(notes.length ? 'br.noMatch' : 'bn.h')), h('p', { class: 'ink2' }, w(notes.length ? 'br.noMatchWhy' : 'bn.what')),
    notes.length || !own ? null : [h('p', { class: 'small ink2' }, w('bn.say')), h('div', { class: 'actions' }, h('a', { class: 'btn primary', id: 'bn-new', href: url.page(route.company, p.id, 'brain', 'new') }, icon('plus', 's16'), w('br.new')), aiBtn(w('bn.tell'), { id: 'bn-tell', onClick: tell }))]));
}
// asked: the title of a note that somebody has to write (the list of what a project lacks); what it should hold is said beside it
function newNote(ctx, asked) {
  if (asked && mem.fresh?.asked !== asked) mem.fresh = { name: asked, type: 'note', asked };
  const { p, route } = ctx, f = (mem.fresh ??= { name: '', type: 'note' }), row = asked ? p.live?.lacks?.find((r) => r.kind === 'toWrite' && r.name === asked) : null;
  const send = () => { const out = act('brNew', { project: p.id, name: f.name, type: f.type, content: '' }); if (!out.error) { mem.fresh = null; go(url.item(route.company, p.id, { kind: 'brain', id: out.id }, { edit: true })); } };
  return h('section', { class: 'tst-one tst-trace' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, w('br.new'))), h('form', { class: 'tst-form', onSubmit: (e) => { e.preventDefault(); send(); } },
    row ? h('div', { class: 'field', id: 'nn-asked' }, saidOf(row)) : null,
    h('div', { class: 'field' }, h('label', { for: 'nn-name' }, w('br.f.title')), h('input', { class: 'input', id: 'nn-name', value: f.name, onInput: (e) => { f.name = e.target.value; } })),
    h('div', { class: 'field' }, h('label', { for: 'nn-type' }, w('br.f.type')), h('select', { class: 'select', id: 'nn-type', onChange: (e) => { f.type = e.target.value; } }, TYPES.filter((t) => t !== 'knowledge').map((t) => h('option', { value: t, selected: t === f.type }, w(`br.type.${t}`))))),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'submit', id: 'nn-make' }, w('br.make')), h('a', { class: 'btn ghost', href: url.page(route.company, p.id, 'brain') }, w('shell.cancel')))));
}

// ---------- the graph ----------
function graphPage(ctx, segs, notes, m) {
  const { d, p, route } = ctx, g = m.g, co = route.company;
  const all = graphRows(d, p, { runs: d.testRuns ?? [], asks: d.asks ?? [], questions: (d.brainQuestions?.[p.id] ?? []).filter((q) => !q.retired) });
  m.places = place(all, m.places);
  const at = all.nodes.find((n) => n.id === segs[1]) ?? null, around = !!at && segs[2] === 'around';
  const rows = shown(all, { type: g.type || null, tag: g.tag || null, state: g.state || null, rel: g.rel || null, around: around ? at.id : null });
  const here = (n, near) => url.page(co, p.id, 'brain', `graph${n ? `/${n}${near ? '/around' : ''}` : ''}`);
  const to = (n) => ({ note: () => url.item(co, p.id, { kind: 'brain', id: n.ref }), thread: () => url.pg(co, p.id, n.ref), step: () => url.wf(co, p.id, { step: n.ref }), run: () => url.page(co, p.id, 'testing', `run/${n.ref}`), test: () => url.page(co, p.id, 'testing', `cases/${n.ref}`), question: () => url.page(co, p.id, 'testing', `knowledge/${n.ref ?? ''}`), file: () => (n.ref ? url.item(co, p.id, parseRef(n.ref)) : null) })[n.kind]?.();
  // the address keeps what was chosen, so the way back from the Canvas or a note comes to the same place
  const open = (n) => { go(here(n.id, around), { replace: true }); const href = to(n); if (href) go(href); };
  const kind = (n) => (n.kind === 'note' ? `${w(`br.type.${n.type}`)}, ${w(`br.state.${n.state}`)}` : w(`br.node.${n.kind}`));
  const svg = rows.nodes.length || d.live && !all.nodes.length ? graphView(rows, m.places, { at: at?.id ?? null, view: (m.view ??= { k: 1, x: 0, y: 0 }), words: { kind, rel: (r) => w(`br.rel.${r}`), label: w('br.graphLabel', { n: rows.nodes.length }) }, onOpen: open }) : null;
  return h('section', { class: 'tst-one br-graph' },
    h('div', { class: 'tst-filter br-gf' }, pick('bg-type', w('br.f.type'), g.type, w('br.all.type'), TYPES.map((t) => [t, w(`br.type.${t}`)]), (v) => { g.type = v; }), pick('bg-tag', w('br.f.tag'), g.tag, w('br.all.tag'), tagsOf(notes).map((t) => [t, t]), (v) => { g.tag = v; }), pick('bg-state', w('br.f.state'), g.state, w('br.all.state'), STATES.map((s) => [s, w(`br.state.${s}`)]), (v) => { g.state = v; }), pick('bg-rel', w('br.f.rel'), g.rel, w('br.all.rel'), RELS.map((r) => [r, w(`br.rel.${r}`)]), (v) => { g.rel = v; }),
      at ? h('div', { class: 'seg', role: 'group', 'aria-label': w('br.reach') }, h('a', { class: `btn sm ${around ? '' : 'on'}`, id: 'bg-whole', href: here(at.id) }, w('br.whole')), h('a', { class: `btn sm ${around ? 'on' : ''}`, id: 'bg-around', href: here(at.id, true) }, w('br.around', { name: at.name.length > 26 ? `${at.name.slice(0, 25)}…` : at.name }))) : null,
      h('span', { class: 'grow' }), h('span', { class: 'br-legend small muted' }, h('i', { class: 'lg note' }), w('br.lg.note'), h('i', { class: 'lg open' }), w('br.lg.open'), h('i', { class: 'lg other' }), w('br.lg.other'))),
    h('div', { class: 'br-gbox' }, svg && !all.nodes.length ? h('p', { class: 'pad small muted', id: 'bg-empty' }, w(d.live ? 'bn.none' : 'br.noNotes')) : null, svg ?? h('p', { class: 'pad small muted' }, w('br.noMatch')), svg ? h('div', { class: 'br-zoom' }, [['plus', 'in', () => svg.zoom(1.3)], ['minus', 'out', () => svg.zoom(1 / 1.3)], ['fit', 'fit', () => svg.fit()]].map(([ic, k, go]) => h('button', { type: 'button', class: 'icon-btn', id: `bg-z-${k}`, 'aria-label': w(`br.z.${k}`), title: w(`br.z.${k}`), onClick: go }, icon(ic)))) : null),
    h('p', { class: 'small muted pad br-gnote' }, w('br.graphHint')));
}
