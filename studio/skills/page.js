// Skills & resources: one table of the Skills this project may use, one of its files. A row opens the item in its own Markdown, with what
// was read from it. Code that a Skill mentions is named and never run.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, aiBtn } from '../ui/parts.js';
import { toast } from '../ui/overlays.js';
import { go, url, parseItem } from '../router.js';
import { w } from '../words.js';
import { openAgent } from '../context/open.js';
import { person } from '../model.js';
import { size } from '../ui/format.js';
import { inScope, look, mayEdit } from '../brain/scope.js';
import { currentOf, latestApproved, versionAt, versionState } from '../brain/versions.js';
import { shell, act, redraw, stateMark, typeWord, scopeWord, maker, readText, usesEl, backFrom, sourceEl } from '../brain/parts.js';
import { itemMiddle, itemSide, mdOf, kvRow } from '../brain/item.js';
import { latestOf } from '../resources.js';
import { skillRows, fileRows, readSkill } from './skill.js';
import { previewOf, TEXT, typeOf } from './files.js';

const mem = {};
const uses = (us) => (us.length ? `${us.slice(0, 2).map((u) => u.stepName ?? u.agentName ?? u.skillName).join(', ')}${us.length > 2 ? ` +${us.length - 2}` : ''}` : h('span', { class: 'muted' }, w('sk.notUsed')));

export function renderSkills(ctx) {
  const { route, d, p } = ctx, segs = (route.sub ?? '').split('/').filter(Boolean), page = segs[0] ?? 'skills', m = (mem[p.id] ??= { q: '', state: '', level: '' });
  const files = page === 'files' || page === 'file';
  const skillIn = h('input', { type: 'file', accept: '.md,text/markdown', hidden: true, id: 'sk-file', onChange: async (e) => { const f = e.target.files[0]; if (!f) return; const text = await readText(f); if (text == null) return toast(w('sk.no.notText')); const o = act('skImport', { project: p.id, text, fileName: f.name }); if (!o.error) go(url.item(route.company, p.id, { kind: 'skill', id: o.id })); } });
  const fileIn = h('input', { type: 'file', hidden: true, id: 'fl-file', onChange: async (e) => { const f = e.target.files[0]; if (!f) return; const o = act('flAdd', { project: p.id, name: f.name, size: f.size, text: TEXT.includes(typeOf(f.name)) ? await readText(f) : null }); if (!o.error) go(url.item(route.company, p.id, { kind: 'file', id: o.id })); } });
  const make = !maker(d, p) ? [] : files ? [fileIn, btn(w('sk.addFile'), { kind: 'primary', icon: 'plus', id: 'fl-add', onClick: () => fileIn.click() })]
    : [skillIn, btn(w('sk.import'), { icon: 'upload', id: 'sk-import', onClick: () => skillIn.click() }), h('a', { class: 'btn primary', id: 'sk-new', href: url.page(route.company, p.id, 'skills', 'new') }, icon('plus', 's16'), w('sk.new'))];
  // on the list the agent is asked about nothing in particular; an open Skill has its own button, which brings that Skill
  const actions = [page === 'skills' ? askBtn(ctx) : null, ...make];
  const body = page === 'skill' ? skillOne(ctx, parseItem(segs.slice(1))) : page === 'file' ? fileOne(ctx, parseItem(segs.slice(1))) : page === 'new' ? newSkill(ctx) : files ? fileTable(ctx) : skillTable(ctx, m);
  const el = shell(ctx, { page: 'skills', title: w('menu.skills'), tabs: [['skills', ''], ['files', 'files']], on: files ? 'files' : 'skills', note: w(files ? 'sk.note.files' : 'sk.note'), actions, body });
  if (['skill', 'file'].includes(page)) el.classList.add('deep');
  return el;
}

function skillTable(ctx, m) {
  const { d, p, route } = ctx, rows = skillRows(d, p, { q: m.q, state: m.state || undefined, level: m.level || undefined });
  const pick = (id, k, all, opts) => h('select', { class: 'select', id, 'aria-label': all, onChange: (e) => { m[k] = e.target.value; redraw(); } }, h('option', { value: '' }, all), opts.map(([v, t]) => h('option', { value: v, selected: m[k] === v }, t)));
  return h('section', { class: 'tst-one' }, h('div', { class: 'tst-filter br-gf' }, h('input', { class: 'input sm', type: 'search', id: 'sk-q', placeholder: w('sk.find'), 'aria-label': w('sk.find'), value: m.q, onInput: (e) => { m.q = e.target.value; redraw(); } }),
    pick('sk-f-state', 'state', w('br.all.state'), ['draft', 'approved', 'retired'].map((s) => [s, w(`br.state.${s}`)])), pick('sk-f-level', 'level', w('sk.all.level'), ['project', 'company', 'platform'].map((s) => [s, w(`sk.level.${s}`)]))),
  h('div', { class: 'tst-scroll', 'data-scroll': 'skills' }, rows.length || d.live && !m.q && !m.state && !m.level ? h('table', { class: 'table', id: 'sk-table' }, h('thead', null, h('tr', null, ['name', 'state', 'scope', 'version', 'used'].map((k) => h('th', { scope: 'col' }, w(`sk.c.${k}`))))), h('tbody', null, rows.length ? null : h('tr', null, h('td', { colspan: 5, class: 'muted', id: 'sk-empty' }, w('sk.empty'))), rows.map((r) => h('tr', { class: 'click', 'data-skill': r.item.id, onClick: (e) => { if (!e.target.closest('a')) go(url.item(route.company, p.id, r.item)); } },
    h('td', null, h('a', { href: url.item(route.company, p.id, r.item) }, h('b', null, r.item.name)), h('div', { class: 'small muted' }, r.purpose || '—')), h('td', { class: 'nw' }, stateMark(r.state), r.editing ? h('div', { class: 'small muted' }, w('sk.editing')) : null), h('td', null, scopeWord(d, r.item), h('div', { class: 'small muted' }, r.level === 'platform' ? w('sk.readOnly') : r.item.owner ? person(d, r.item.owner).name : '')), h('td', null, r.version != null ? `v${r.version}` : '—'), h('td', null, uses(r.uses)))))) : h('p', { class: 'pad muted' }, w('br.noMatch'))));
}

const FILE_MARK = { attached: ['ok', 'ok'], missing: ['warn', 'block'], code: ['code', 'todo'], output: ['output', 'todo'] };
function skillOne(ctx, x) {
  const { d, p, route } = ctx, it = inScope(d, p, ['skill']).find((s) => s.id === x.id);
  if (!it) return gone(ctx, 'skill', x);
  const s = readSkill(d, p, it, x.version), at = (id) => url.item(route.company, p.id, id);
  // the sections are the way into the text, and the rules stand in the text only
  const jump = s.sections.length ? h('nav', { 'aria-label': w('sk.sections') }, h('h3', null, w('sk.sections')), h('ol', { class: 'plain small', id: 'sk-sections' }, s.sections.map((y) => h('li', null, h('button', { type: 'button', class: 'link-btn', 'data-section': y.id, onClick: () => document.getElementById(`md-${y.id}`)?.scrollIntoView({ block: 'start' }) }, y.title))))) : null;
  const files = h('section', { class: 'tst-sec' }, h('h3', null, w('sk.files')), s.files.length ? h('ul', { class: 'plain small', id: 'sk-files' }, s.files.map((f) => h('li', { 'data-file': f.name, 'data-state': f.state }, f.ref ? h('a', { href: at(f.ref) }, f.name) : f.name, ' ', h('span', { class: `st ${FILE_MARK[f.state][1]}` }, icon(FILE_MARK[f.state][0], 's16'), w(f.later ? 'sk.file.later' : `sk.file.${f.state}`))))) : h('p', { class: 'small muted' }, w('sk.files.none')));
  return h('div', { class: 'tst-cases br-two' }, itemMiddle(ctx, it, x, { body: (text) => mdOf(ctx, text), also: askBtn(ctx, it.id, x.version) }), itemSide(ctx, it, x, { first: jump, more: files }));
}
function newSkill(ctx) {
  const { p, route } = ctx, f = (mem.fresh ??= { name: '' });
  const send = () => { const o = act('skNew', { project: p.id, name: f.name }); if (!o.error) { mem.fresh = null; go(url.item(route.company, p.id, { kind: 'skill', id: o.id }, { edit: true })); } };
  return h('section', { class: 'tst-one' }, h('form', { class: 'tst-form', onSubmit: (e) => { e.preventDefault(); send(); } }, h('h2', { tabindex: '-1' }, w('sk.new')), h('div', { class: 'field' }, h('label', { for: 'ns-name' }, w('sk.c.name')), h('input', { class: 'input', id: 'ns-name', value: f.name, onInput: (e) => { f.name = e.target.value; } }), h('div', { class: 'help' }, w('sk.newHelp'))),
    h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn primary', id: 'ns-make' }, w('sk.make')), h('a', { class: 'btn ghost', href: url.page(route.company, p.id, 'skills') }, w('shell.cancel')))));
}
function gone(ctx, kind, x) {
  const s = look(ctx.d, ctx.p, { kind, id: x.id }).state;
  return h('section', { class: 'tst-one' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, w(s === 'restricted' ? 'br.state.restricted' : 'br.gone')), h('p', { class: 'small muted' }, w('br.goneWhy'))));
}

// ---------- files ----------
function fileTable(ctx) {
  const { d, p, route } = ctx, rows = fileRows(d, p);
  return h('section', { class: 'tst-one' }, h('div', { class: 'tst-scroll', 'data-scroll': 'files' }, rows.length ? h('table', { class: 'table', id: 'fl-table' }, h('thead', null, h('tr', null, ['file', 'type', 'version', 'source', 'who', 'used'].map((k) => h('th', { scope: 'col' }, w(`sk.c.${k}`))))), h('tbody', null, rows.map((r) => h('tr', { class: 'click', 'data-file': r.item.id, onClick: (e) => { if (!e.target.closest('a')) go(url.item(route.company, p.id, r.item)); } },
    h('td', null, h('a', { href: url.item(route.company, p.id, r.item) }, h('b', null, r.item.name)), h('div', { class: 'small muted' }, r.size ? size(r.size) : '—')), h('td', null, typeWord(r.item)), h('td', null, `v${r.version}`), h('td', { class: 'small' }, sourceEl(ctx, r.item.source?.kind === 'slot' ? { ...r.item.source, kind: 'person' } : r.item.source)), h('td', null, scopeWord(d, r.item)), h('td', null, uses(r.uses)))))) : h('p', { class: 'pad muted' }, w('sk.files.empty'))));
}
function fileOne(ctx, x) {
  const { d, p } = ctx, row = fileRows(d, p).find((r) => r.item.id === x.id);
  if (!row) return gone(ctx, 'file', x);
  const it = row.item, v = versionAt(it, x.version) ?? latestOf(it), s = previewOf(d, it, v.v), more = s.more ? h('p', { class: 'small muted' }, w('sk.more', { n: s.more })) : null;
  return h('div', { class: 'tst-cases br-two' }, h('section', { class: 'tst-one tst-trace' }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, backFrom(ctx, x), h('h2', { tabindex: '-1' }, it.name), stateMark(versionState(it, v.v), h('span', { class: 'muted' }, ` v${v.v}`)))),
    h('div', { class: 'tst-scroll pad', 'data-scroll': 'file' }, s.kind === 'none' ? h('p', { id: 'fl-none' }, `${s.name}${s.size ? `, ${size(s.size)}` : ''}. ${w(s.why)}`) : s.kind === 'table' ? [h('table', { class: 'table tight', id: 'fl-csv' }, h('thead', null, h('tr', null, s.head.map((c) => h('th', null, c)))), h('tbody', null, s.rows.map((r) => h('tr', null, r.map((c) => h('td', null, c)))))), more] : [s.kind === 'code' ? h('p', { class: 'small' }, icon('code', 's16'), ` ${w('sk.file.code')}`) : null, h('pre', { class: 'res-text', id: 'fl-text' }, s.lines.join('\n')), more])),
  itemSide(ctx, { ...it, source: it.source?.kind === 'slot' ? { ...it.source, kind: 'person' } : it.source }, x, { top: [kvRow(w('sk.c.type'), typeWord(it)), kvRow(w('sk.c.size'), v.size ? size(v.size) : '—')], usedBy: usesEl(ctx, row.uses, 'fl-uses') }));
}
function askBtn(ctx, id, version) {
  return aiBtn(w('ov.ask'), { ...(id ? { kind: 'sm' } : {}), id: 'ask-agent', 'aria-haspopup': 'dialog', onClick: (e) => openAgent(ctx, { intent: 'ask', refs: id ? [{ kind: 'skill', id, ...(version ? { version: String(version) } : {}) }] : [], anchor: e.currentTarget }) });
}
