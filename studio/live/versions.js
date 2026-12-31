// Saved versions in the pages: the selector and Save version in the head of the workflow, and the history: one version to look at (read only), what differs, and Restore, which only makes a proposal. The server keeps them (server/studio/versions.ts).
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { closePop, confirmDialog, pickList, popover, toast } from '../ui/overlays.js';
import { ago, dayTime } from '../ui/format.js';
import { url, go, testAt } from '../router.js';
import '../words.engineering.js';
import { w } from '../words.js';
import { canEdit, graphOf } from '../model.js';
import { fieldWords, valueWords } from './diffWords.js';
import { asOf } from './shape.js';
import { kindOf, toGraph } from './map.js';
import { api } from './api.js';

const at = (p, more) => `/api/studio/projects/${encodeURIComponent(p)}/${more}`, held = {}, redraw = () => window.dispatchEvent(new Event('studio:redraw')), load = () => window.dispatchEvent(new Event('studio:load'));
/** null: this server keeps no versions yet, and the pages show nothing of them */
export const versionsOf = (p) => p.live?.versions ?? null;
export const newestOf = (p) => versionsOf(p)?.list[0] ?? null;
/** how the draft stands to what was saved */
export const draftSays = (p) => { const v = versionsOf(p); return !v?.list.length ? w('vr.none') : w(v.now ? 'vr.same' : 'vr.changed', { v: `V${v.now ?? v.from}` }); };
/** what the draft is compared with, and the words for how many things differ: the saved version it came from; without one, its first draft, and then the count says that it is about history. same: nothing is counted, the draft is that version */
export function draftBase(d, p, g) {
  const v = p?.live ? versionsOf(p) : null, base = d.graphBase?.[g.id]; if (!v) return { ...base, says: null };
  if (v.now) return { kind: 'version', label: `V${v.now}`, graph: g, same: `V${v.now}`, says: null };
  const from = v.from ?? null, held = from ? versionHeld(p, from) : null; if (from) return { kind: 'version', label: `V${from}`, graph: held?.draft ? graphIn(p, held) : g, reading: !held?.draft, says: (n) => w(n === 1 ? 'vr.since1' : 'vr.sinceN', { n, v: `V${from}` }) };
  return { ...base, says: (n) => w(base?.kind === 'agent' ? (n === 1 ? 'vr.first1' : 'vr.firstN') : (n === 1 ? 'vr.empty1' : 'vr.emptyN'), { n }) };
}
/** a saved version never changes, so it is read once; a comparison with the draft is read again when the draft moved */
function get(p, more, mark = '') { const key = `${p}/${more}/${mark}`; if (!(key in held)) { held[key] = undefined; api('GET', at(p, more), undefined, p).then((x) => { held[key] = x; }, (e) => { held[key] = { refused: e.message }; }).finally(redraw); } return held[key]; }
export const versionHeld = (p, n) => get(p.id, `versions/${n}`);

/** Draft, V2, V1 …: one list for the workflow, Testing and wherever a version is chosen */
export function versionPicker({ p, id, label, on = 'draft', onPick, more = [] }) {
  const v = versionsOf(p); if (!v) return null;
  return h('button', { type: 'button', class: 'btn sm vr-pick', id, 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: w('vr.pick'), onClick: (e) => {
    const el = pickList({ label: w('vr.pick'), wrap: true, items: [{ id: 'draft', text: w('vr.draft'), sub: draftSays(p), icon: on === 'draft' ? 'check' : 'draft' }, ...v.list.map((x) => ({ id: String(x.n), text: `${x.name} · ${x.note}`, sub: [w('vr.by', { by: x.by, when: ago(x.at) }), x.via ? w('vr.via', { via: x.via }) : null].filter(Boolean).join(' · '), icon: String(on) === String(x.n) ? 'check' : 'clock' })), ...more], onPick: (x) => onPick(x.id) });
    popover(e.currentTarget, el); el.focusFirst();
  } }, label, icon('chevDown', 's16'));
}
export function versionHead(ctx, on = 'draft') {
  const { p, route } = ctx, v = versionsOf(p); if (!v) return null;
  const label = on === 'draft' ? h('span', { class: 't' }, h('b', null, w('vr.draft')), h('span', { class: 'muted' }, ` ${draftSays(p)}`)) : h('b', null, `V${on}`);
  return versionPicker({ p, id: 'vr-pick', label, on, more: v.list.length ? [{ sep: true }, { id: 'history', text: w('vr.title'), icon: 'clock' }] : [], onPick: (x) => go(url.wf(route.company, p.id, x === 'draft' ? {} : { version: x === 'history' ? String(v.list[0].n) : x, vs: x === 'history' ? 'draft' : null })) });
}
let note = '';
export function saveButton(ctx) {
  const { d, p } = ctx; if (!versionsOf(p) || !canEdit(d, p) || !graphOf(d, p).nodes.length) return null;
  return btn(w('vr.save'), { id: 'vr-save', 'aria-label': w('vr.save'), title: `${w('vr.save')}. ${w('vr.saveTip')}`, 'aria-haspopup': 'dialog', onClick: (e) => {
    const input = h('input', { class: 'input', id: 'vr-note', maxlength: 300, placeholder: w('vr.noteEx'), value: note, onInput: (x) => { note = x.target.value; }, onKeydown: (x) => { if (x.key === 'Enter') { x.preventDefault(); void send(); } } });
    const send = async () => {
      if (!note.trim()) { input.focus(); return; }
      try { const r = await api('POST', at(p.id, 'versions'), { base: p.live.print, note }, p.id); note = ''; closePop(); toast([w(r.same ? 'vr.sameSaid' : 'vr.saved', { v: r.name }), r.lacks.length ? w('vr.lacks', { n: r.lacks.length }) : null].filter(Boolean).join('. ')); load(); } catch (x) { toast(x.message); }
    };
    popover(e.currentTarget, h('div', { class: 'vr-save', role: 'dialog', 'aria-label': w('vr.save') }, h('label', { for: 'vr-note' }, w('vr.note')), input, h('p', { class: 'small muted' }, w('vr.saveTip')), btn(w('vr.save'), { kind: 'primary', id: 'vr-send', onClick: send })), { align: 'right' }); input.focus();
  } });
}
/** the drawing of a saved version */
export const graphIn = (p, v) => { const g = toGraph(v.draft, v.canvas, asOf({ kind: p.mode === 'app' ? 'app' : 'workflow', id: p.id })); return { ...g, edges: g.edges.map((e, i) => ({ ...e, id: `e${i + 1}` })) }; };

/** whether Touchstone can run this step alone */
export const stepAlone = (s) => Boolean(s?.id) && ['ai', 'check', 'tool', 'sort'].includes(kindOf(s)) && s.where !== 'client' && !String(s.tool ?? '').startsWith('wanted:');
function diffEl(x, nameOf) {
  if (!x) return h('p', { class: 'muted', role: 'status' }, w('vr.reading')); if (x.refused) return h('p', { class: 'err', role: 'alert' }, x.refused); if (!x.total) return h('p', { class: 'muted' }, w('vr.noDiff'));
  const names = (k, rows) => (rows.length ? h('li', { 'data-diff': k }, h('span', { class: 'chip' }, w(`vr.${k}`)), ' ', rows.map((r) => r.name).join(', ')) : null);
  const part = (k) => { const g = x[k]; return g.added.length + g.removed.length + g.changed.length ? h('section', { 'data-of': k }, h('h4', null, w(`vr.${k}`)), h('ul', { class: 'plain' }, names('added', g.added), names('removed', g.removed), g.changed.map((r) => h('li', { 'data-diff': 'changed' }, h('span', { class: 'chip' }, w('vr.chg')), ' ', h('b', null, r.name), h('dl', { class: 'vr-f' }, r.fields.map((f) => [h('dt', null, fieldWords(f.field)), h('dd', null, h('div', null, h('span', { class: 'small muted' }, w('vr.was')), h('pre', null, valueWords(f.field, f.was, nameOf))), h('div', null, h('span', { class: 'small muted' }, w('vr.now')), h('pre', null, valueWords(f.field, f.now, nameOf))))])))))) : null; };
  const line = (t) => ({ name: t.split(' → ').map(nameOf).join(' → ') });
  return h('div', { class: 'vr-diff', id: 'vr-diff' }, h('p', null, h('b', null, w(x.total === 1 ? 'vr.diff1' : 'vr.diff', { a: x.from, b: x.to, n: x.total }))), ['steps', 'inputs', 'outputs', 'conditions', 'cases'].map(part),
    x.edges.added.length + x.edges.removed.length ? h('section', { 'data-of': 'edges' }, h('h4', null, w('vr.edges')), h('ul', { class: 'plain' }, names('added', x.edges.added.map(line)), names('removed', x.edges.removed.map(line)))) : null, x.order ? h('p', null, w('vr.order')) : null);
}
/** the page of one version. stage: the canvas, drawn by the page of the workflow */
export function versionPage(ctx, stageOf) {
  const { d, p, route } = ctx, n = Number(route.wf.version), vs = route.wf.vs, all = versionsOf(p), row = all?.list.find((x) => x.n === n), v = row ? versionHeld(p, n) : null, to = (more) => url.wf(route.company, p.id, { version: String(n), vs, ...more });
  const head = h('div', { class: 'wf-head' }, h('a', { class: 'icon-btn back', id: 'vr-back', href: url.wf(route.company, p.id), 'aria-label': w('vr.back'), title: w('vr.back') }, icon('back')), h('h1', { tabindex: '-1', title: p.name }, h('span', { class: 't' }, p.name)), all ? versionHead(ctx, row ? n : 'draft') : null, h('span', { class: 'tag plain' }, w('vr.ro')), h('span', { class: 'grow' }),
    row ? [h('a', { class: 'btn', id: 'vr-test', href: testAt(route.company, p.id, row) }, icon('flask', 's16'), w('vr.test')), canEdit(d, p) && all.now !== n ? btn(w('vr.restore'), { kind: 'primary', id: 'vr-restore', title: w('vr.restoreTip'), onClick: () => confirmDialog({ title: `${w('vr.restore')}: V${n}`, body: w('vr.restoreTip'), confirm: w('vr.restore'), onConfirm: async () => { try { await api('POST', at(p.id, 'versions-restore'), { version: n, base: p.live.print }, p.id); toast(w('vr.restored', { v: `V${n}` })); load(); go(url.wf(route.company, p.id)); } catch (e) { toast(e.message); } } }) }) : null] : null);
  const say = (t) => h('div', { class: 'page wfp' }, head, h('div', { class: 'xt-none' }, h('p', { class: 'ink2', role: 'status' }, t))); if (!all) return say(w('mc.old')); if (!row) return say(w('vr.gone')); if (!v) return say(w('vr.reading')); if (v.refused) return say(v.refused);
  const g = graphIn(p, v), diff = vs ? get(p.id, `versions-diff?from=${n < Number(vs) || vs === 'draft' ? n : vs}&to=${n < Number(vs) || vs === 'draft' ? vs : n}`, vs === 'draft' ? p.live.print : '') : null, names = new Map([...graphOf(d, p).nodes, ...g.nodes].map((x) => [x.id, x.name])), node = g.nodes.find((x) => x.id === route.wf.step), raw = v.draft.steps.find((s) => s.id === route.wf.step) ?? (node ? { name: node.name, ...(node.type === 'input' ? { inputs: v.draft.fields } : { outputs: v.draft.outputs ?? [] }) } : null);
  const side = h('aside', { class: 'wf-insp vr-side', 'aria-label': w('vr.title') }, h('div', { class: 'vr-b', 'data-scroll': `version/${p.id}/${n}` }, h('h2', { id: 'vr-t', tabindex: '-1' }, row.name), h('p', null, row.note), h('p', { class: 'small muted' }, h('span', { title: dayTime(row.at) }, w('vr.by', { by: row.by, when: ago(row.at) })), row.via ? ` · ${w('vr.via', { via: row.via })}` : '', ' · ', w('vr.print', { x: row.revision.slice(0, 8) })),
    v.lacks.length ? h('p', { class: 'small ink2' }, w('vr.lacks', { n: v.lacks.length })) : null,
    h('div', { class: 'field' }, h('label', { for: 'vr-vs' }, w('vr.with')), h('select', { class: 'select', id: 'vr-vs', onChange: (e) => go(url.wf(route.company, p.id, { version: String(n), vs: e.target.value || null })) }, h('option', { value: '' }, w('vr.nothing')), h('option', { value: 'draft', selected: vs === 'draft' }, w('vr.draft')), all.list.filter((x) => x.n !== n).map((x) => h('option', { value: x.n, selected: vs === String(x.n) }, `${x.name} · ${x.note}`)))),
    vs ? diffEl(diff, (x) => names.get(x) ?? x) : null,
    raw ? h('section', { id: 'vr-step' }, h('h3', null, `${w('vr.step')}: ${raw.name ?? raw.id}`), stepAlone(raw) ? h('a', { class: 'btn sm', id: 'vr-step-test', href: testAt(route.company, p.id, row, `step/${raw.id}`) }, icon('flask', 's16'), w('te.step')) : null, h('dl', { class: 'vr-f' }, Object.entries(raw).filter(([k]) => !['id', 'name', 'thai', 'at'].includes(k)).map(([k, x]) => [h('dt', null, fieldWords(k)), h('dd', null, h('pre', null, valueWords(k, x, (id) => names.get(id) ?? id)))]))) : null,
    h('section', null, h('h3', null, w('vr.title')), h('ul', { class: 'vr-l' }, all.list.map((x) => h('li', null, h('a', { href: url.wf(route.company, p.id, { version: String(x.n) }), 'aria-current': x.n === n ? 'page' : null, 'data-version': x.n }, h('b', null, x.name), ` ${x.note}`, h('span', { class: 'small muted' }, w('vr.by', { by: x.by, when: ago(x.at) })))))))));
  const marks = diff?.steps ? Object.fromEntries([...diff.steps[diff.to === row.name ? 'added' : 'removed'].map((x) => [x.id, 'add']), ...diff.steps.changed.map((x) => [x.id, 'change'])]) : null;
  const wrap = h('div', { class: 'vr-stage' }, stageOf(g, marks)); // a step is read here and never opened for editing
  const pick = (e) => { const el = e.target.closest?.('[data-node], .wfn'); if (!el || (e.type === 'keydown' && !['Enter', ' '].includes(e.key))) return; e.stopPropagation(); if (e.type === 'pointerdown') return; e.preventDefault(); const id = el.closest('[data-node]')?.dataset.node ?? el.querySelector('[data-node]')?.dataset.node ?? (el.id || el.querySelector('[id^=wfn-]')?.id || '').replace(/^wfn-/, ''); if (!id) return; go(to({ step: id })); };
  for (const ev of ['click', 'keydown', 'pointerdown', 'dblclick', 'contextmenu']) wrap.addEventListener(ev, pick, true);
  return h('div', { class: 'page wfp', id: 'vr-page' }, head, h('div', { class: 'wf-body with-side' }, wrap, side));
}
