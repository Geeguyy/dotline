// Save to Brain: the form on a message, a run or a verdict, and the card where a person decides on a proposal. Both stand in the thread,
// on a run's page and on the note itself, and are the same everywhere.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { ago } from '../ui/format.js';
import { person } from '../model.js';
import { inScope, mayApprove } from './scope.js';
import { textOf, latestApproved, currentOf } from './versions.js';
import { titleFrom, mayTouch, unproven } from './proposals.js';
import { act, redraw, diffEl, sourceEl, stateMark, typeWord, whyAsk, shownText } from './parts.js';

const forms = new Map(), editing = new Map();
const TYPES = ['decision', 'constraint', 'lesson', 'note', 'fact'];
const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);

// the words of a message without the marks of its citations
export const bare = (text) => String(text ?? '').replace(/\s*⟦[^⟧]*⟧/g, '').trim();
export const isOpen = (key) => forms.has(key);
export function openForm(key, { text, type = 'lesson' }) {
  const sel = String(globalThis.getSelection?.() ?? '').trim();
  const words = sel && text.includes(sel) ? sel : text; // the words a person marked, or all of them
  forms.set(key, { text: words, name: titleFrom(words), type, why: '', change: '' });
  redraw(); queueMicrotask(() => document.getElementById('sv-text')?.focus());
}
export function proposeForm(ctx, key, source) {
  const { d, p } = ctx, f = forms.get(key);
  if (!f) return null;
  const notes = inScope(d, p).filter((n) => currentOf(n)), near = mayTouch(d, p, f.text).map((x) => x.id), weak = unproven(source);
  const [how, id] = f.change ? f.change.split(':') : [null, null], old = id ? notes.find((n) => n.id === id) : null;
  const set = (k) => (e) => { f[k] = e.target.value; }, later = (k) => (e) => { f[k] = e.target.value; redraw(); };
  const opt = (v, t) => h('option', { value: v, selected: f.change === v }, t);
  const send = () => { const out = act('brPropose', { project: p.id, name: f.name, type: f.type, content: f.text, why: f.why.trim(), source, changes: old ? { id: old.id, how } : null }); if (!out.error) { forms.delete(key); redraw(); } };
  const mine = [...notes].sort((a, b) => near.includes(b.id) - near.includes(a.id)).filter((n) => n.scope?.level === 'project');
  return h('form', { class: 'br-form', id: 'sv-form', onSubmit: (e) => { e.preventDefault(); send(); }, onKeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); forms.delete(key); redraw(); } } },
    h('h3', null, w('sv.h')),
    field('sv-text', w('sv.text'), h('textarea', { class: 'textarea', id: 'sv-text', rows: 4, value: f.text, onInput: set('text'), onChange: () => { if (!f.named) f.name = titleFrom(f.text); redraw(); } })),
    field('sv-change', w('sv.change'), h('select', { class: 'select', id: 'sv-change', onChange: later('change') }, opt('', w('sv.change.no')), mine.map((n) => opt(`version:${n.id}`, w('sv.change.version', { name: n.name }))), notes.filter((n) => near.includes(n.id)).map((n) => opt(`beside:${n.id}`, w('sv.change.beside', { name: n.name })))), near.length ? w('sv.near', { names: notes.filter((n) => near.includes(n.id)).map((n) => n.name).join(', ') }) : null),
    how === 'version' && old ? diffEl(currentOf(old).content, f.text, 'sv-diff') : h('div', { class: 'ed-row' }, field('sv-name', w('br.f.title'), h('input', { class: 'input', id: 'sv-name', value: f.name, onInput: (e) => { f.name = e.target.value; f.named = true; } })),
      field('sv-type', w('br.f.type'), h('select', { class: 'select', id: 'sv-type', onChange: set('type') }, TYPES.filter((t) => !weak || ['lesson', 'note'].includes(t)).map((t) => h('option', { value: t, selected: t === f.type }, w(`br.type.${t}`)))))),
    field('sv-why', w('sv.why'), h('input', { class: 'input', id: 'sv-why', value: f.why, onInput: set('why') })),
    h('p', { class: 'small' }, h('span', { class: 'muted' }, `${w('res.f.source')}: `), sourceEl(ctx, source)),
    weak ? h('p', { class: 'small muted', id: 'sv-weak' }, w('sv.weak')) : null,
    h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn sm primary', id: 'sv-send' }, w('sv.send')), btn(w('shell.cancel'), { kind: 'sm ghost', id: 'sv-cancel', onClick: () => { forms.delete(key); redraw(); } })));
}

// a proposal, wherever it stands: what, why, from where, what it changes, and the person's three answers
export function proposalCard(ctx, it, { title = true } = {}) {
  const { d, p, route } = ctx, x = it.draft, may = mayApprove(d, it, p), ed = editing.has(it.id);
  const before = latestApproved(it), text = shownText(d, p, it, x.content), against = it.against ? inScope(d, p).find((n) => n.id === it.against) : null;
  const yes = () => { const t = editing.get(it.id); const out = act('brAccept', { project: p.id, id: it.id, text: ed && t !== text ? t : null }); if (!out.error) { editing.delete(it.id); redraw(); } };
  return h('section', { class: 'br-card', id: `pc-${it.id}`, 'aria-label': `${w('br.state.proposed')}: ${it.name}` },
    h('div', { class: 'br-card-h' }, stateMark('proposed'), title ? h('a', { href: url.item(route.company, p.id, it) }, h('b', null, it.name)) : null, h('span', { class: 'muted small' }, before ? w('pc.next', { v: before.v }) : typeWord(it), `, ${person(d, x.by).name}, ${ago(x.at)}`)),
    ed ? h('textarea', { class: 'textarea', id: `pc-text-${it.id}`, rows: 5, 'aria-label': w('sv.text'), value: editing.get(it.id), onInput: (e) => editing.set(it.id, e.target.value) }) : before ? diffEl(shownText(d, p, it, before.content), text, `pc-diff-${it.id}`) : title ? h('p', { class: 'br-quote' }, text) : null,
    against ? h('p', { class: 'small st wait' }, icon('warn', 's16'), w('pc.against', { name: against.name })) : null,
    h('dl', { class: 'br-kv' }, h('dt', null, w('pc.why')), h('dd', null, x.why || h('span', { class: 'muted' }, w('pc.noWhy'))), h('dt', null, w('res.f.source')), h('dd', null, sourceEl(ctx, x.source ?? it.source))),
    may.ok ? h('div', { class: 'actions' }, btn(w(ed ? 'pc.yesEdited' : 'pc.yes'), { kind: 'sm primary', icon: 'check', id: `pc-yes-${it.id}`, onClick: yes }),
      ed ? btn(w('shell.cancel'), { kind: 'sm ghost', onClick: () => { editing.delete(it.id); redraw(); } }) : btn(w('pc.edit'), { kind: 'sm', icon: 'draft', id: `pc-edit-${it.id}`, onClick: () => { editing.set(it.id, text); redraw(); queueMicrotask(() => document.getElementById(`pc-text-${it.id}`)?.focus()); } }),
      ed ? null : whyAsk(`no/${it.id}`, { label: w('pc.no'), ask: w('pc.noWhyAsk'), go: w('pc.no'), id: `pc-no-${it.id}`, onSend: (why) => act('brReject', { project: p.id, id: it.id, why }) })) : h('p', { class: 'small muted' }, w(may.why, { who: person(d, may.who).name })));
}

// what was kept from this message or run: a proposal as its card, anything decided as one line
export function keptFrom(ctx, test) {
  const { d, p, route } = ctx;
  const from = (it) => [it.draft?.source, it.source, ...(it.versions ?? []).map((v) => v.source), ...(it.rejected ?? []).map((r) => r.source)].some((s) => s && test(s));
  return inScope(d, p).filter((it) => it.type !== 'fact' || it.draft).filter(from).map((it) => (it.draft?.proposed && test(it.draft.source ?? it.source) ? proposalCard(ctx, it)
    : h('p', { class: 'small br-kept', 'data-kept': it.id }, icon('brain', 's16'), `${w('sv.kept')} `, h('a', { href: url.item(route.company, p.id, it) }, it.name), ' ', stateMark(it.status))));
}
