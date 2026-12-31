// One note, Skill or text open in the middle: its title and state, Edit and Preview, the words, and what a person may decide. The same
// for the notebook and the Skills page. Typing goes to the working draft at once; versions are frozen and only looked at.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { writeSilent, data, dispatch } from '../store.js';
import { go, url } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { ago, dayTime } from '../ui/format.js';
import { latestOf } from '../resources.js';
import { typeDraft } from './actions.js';
import { inScope, mayEdit, mayApprove } from './scope.js';
import * as V from './versions.js';
import { toShown, suggest, take, linksOf, backlinks } from './links.js';
import { parse } from './markdown.js';
import { markdownView } from './view.js';
import { usesOf, historyOf } from '../skills/skill.js';
import { paintWords } from '../ui/saved.js';
import { act, redraw, stateMark, diffEl, whyAsk, backFrom, sourceEl, usesEl, scopeWord, shownText, maker } from './parts.js';
import { proposalCard } from './propose.js';
import { removeBtn } from './removeView.js';

// a title nobody has yet becomes a note, open for writing
export function makeNote(ctx, name) {
  const out = act('brNew', { project: ctx.p.id, name, content: `# ${name}\n\n` });
  if (!out.error) go(url.item(ctx.route.company, ctx.p.id, { kind: 'brain', id: out.id }, { edit: true }));
}
export function mdOf(ctx, text, { line = null, level = 2 } = {}) {
  const { d, p, route } = ctx;
  return markdownView(parse(text), { notes: inScope(d, p), href: (id) => url.item(route.company, p.id, { kind: 'brain', id }), onMake: maker(d, p) ? (t) => makeNote(ctx, t) : null, line, level, say: { missing: w('br.link.missing'), restricted: w('br.link.restricted'), picture: w('br.link.picture') } });
}

// in the live app: whether the server has these words
const savedEl = (it) => { const el = h('span', { class: 'small muted', id: 'br-saved', role: 'status', 'data-key': `${it.kind}/${it.id}` }); return data().live && it.draft ? paintWords(el, it.draft.saving) : el; };
function editor(ctx, it, text) {
  const { p } = ctx, notes = () => inScope(data(), p);
  const list = h('ul', { class: 'br-sug', id: 'br-sug', role: 'listbox', 'aria-label': w('br.sug'), hidden: true });
  const status = savedEl(it);
  let at = 0, now = null;
  const area = h('textarea', { class: 'textarea br-text', id: 'br-text', spellcheck: 'false', 'aria-label': w('br.f.text'), 'aria-controls': 'br-sug', value: text });
  const write = () => {
    const had = !!data()[it.kind === 'brain' ? 'brain' : 'skills'][it.id].draft;
    writeSilent((d) => typeDraft(d, { project: p.id, kind: it.kind, id: it.id, text: area.value }));
    if (!data().live) status.textContent = w('br.saved'); // the live store says it itself, when the server has the words
    if (had !== !!data()[it.kind === 'brain' ? 'brain' : 'skills'][it.id].draft) redraw(); // Approve and Discard come or go
  };
  const shut = () => { now = null; list.hidden = true; };
  const choose = (o) => {
    const r = take(area.value, area.selectionStart, now, o.name);
    area.value = r.text; area.setSelectionRange(r.caret, r.caret); shut(); write();
    document.getElementById('br-text')?.focus();
  };
  const offers = () => [...now.hits.map((n) => ({ name: n.name, note: n })), ...(now.make ? [{ name: now.make, make: true }] : [])];
  const look = () => {
    now = it.kind === 'brain' ? suggest(area.value, area.selectionStart, notes(), { except: it.id }) : null;
    const xs = now ? offers() : [];
    if (!xs.length) return shut();
    at = Math.min(at, xs.length - 1);
    fill(list, xs.map((o, i) => h('li', { role: 'option', 'aria-selected': i === at ? 'true' : 'false', 'data-take': o.name, onMousedown: (e) => { e.preventDefault(); choose(o); } }, icon(o.make ? 'plus' : 'link', 's16'), o.make ? w('br.sug.later', { name: o.name }) : o.name, o.note ? h('span', { class: 'muted' }, ` ${w(`br.state.${o.note.status}`)}`) : null)));
    list.hidden = false;
  };
  area.addEventListener('input', () => { at = 0; write(); look(); });
  area.addEventListener('click', look);
  area.addEventListener('blur', () => setTimeout(shut, 120));
  area.addEventListener('keydown', (e) => {
    if (list.hidden || !now) return;
    const xs = offers();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + xs.length) % xs.length; look(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(xs[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
  });
  return h('div', { class: 'br-edit' }, area, list, h('p', { class: 'small muted br-hint' }, it.kind === 'brain' ? w('br.editHint') : w('sk.editHint'), ' ', status));
}

// x: the address of the item (router.js parseItem). body: what the Skills page shows in place of the preview, when it has more to say
// also: one more press beside Preview and Edit
export function itemMiddle(ctx, it, x, { body, also } = {}) {
  const { d, p, route } = ctx, co = route.company;
  const may = mayEdit(d, it, p), can = mayApprove(d, it, p);
  const at = (o = {}) => url.item(co, p.id, { ...it, version: undefined }, { from: x.from, run: x.run, ...o });
  const old = x.version != null ? V.versionAt(it, x.version) : null, newest = latestOf(it);
  const approved = V.latestApproved(it), out = ['archived', 'retired'].includes(it.status);
  if (x.version != null && !old) return h('section', { class: 'tst-one' }, h('div', { class: 'tst-h' }, h('h2', { tabindex: '-1' }, it.name), h('p', { class: 'small' }, w('br.noVersion', { v: x.version }), ' ', h('a', { href: at() }, w('br.toNewest')))));
  const proposed = it.draft?.proposed && !old, working = it.draft && !it.draft.proposed && !old;
  const edit = x.edit && may.ok && !old && !proposed && !out;
  const raw = old ? old.content : proposed ? newest?.content ?? it.draft.content : V.textOf(it), text = shownText(d, p, it, raw);
  const state = old ? V.versionState(it, old.v) : it.status;
  const v = old ?? (working || (proposed && !newest) ? null : newest);
  const pr = { project: p.id, kind: it.kind, id: it.id };
  const word = it.kind === 'skill' ? 'sk' : 'br';
  const yes = (change) => { const o = act('brApprove', { ...pr, ...(change === undefined ? {} : { change }) }); if (!o.error && x.edit) go(at(), { replace: true }); };
  const clash = working && it.draft.saving?.clash ? it.draft.saving : null, theirs = clash?.theirs, who = theirs ? person(d, theirs.by).name : w('br.somebody'); // somebody else changed the draft: what they wrote is saved, these words are not
  const doing = old ? null : [
    can.ok && !proposed && !out && (working || (newest && !newest.approval) || (d.live && newest?.revoked)) ? (d.live && working && newest ? whyAsk(`approve/${it.id}`, { label: w('br.approve'), ask: w('br.approveWhy'), go: w('br.approve'), icon: 'check', kind: 'sm primary', calm: true, id: 'br-approve', onSend: yes }) : btn(w('br.approve'), { kind: 'sm primary', icon: 'check', id: 'br-approve', onClick: () => yes() })) : null,
    clash ? btn(w('br.mine'), { kind: 'sm', id: 'br-mine', onClick: () => act('brMine', pr) }) : null,
    working && (newest || clash) ? btn(w('br.discard'), { kind: 'sm', id: 'br-discard', onClick: () => { act('brDiscard', pr); } }) : null,
  ];
  const head = h('div', { class: 'tst-h' },
    h('div', { class: 'tst-ht' }, backFrom(ctx, x),
      edit ? h('input', { class: 'input br-title', id: 'br-title', 'data-kept': it.versions.length ? '' : null, value: it.name, 'aria-label': w('br.f.title'), onChange: (e) => { const o = act('brRename', { ...pr, name: e.target.value }); if (o.error) e.target.value = it.name; } }) : h('h2', { tabindex: '-1', id: 'br-name' }, it.name),
      stateMark(proposed && !newest ? 'proposed' : state, v ? h('span', { class: 'muted' }, ` v${v.v}`) : null), h('span', { class: 'grow' }),
      old || (proposed && !newest) ? null : h('div', { class: 'seg', role: 'group', 'aria-label': w('br.view') }, h('a', { class: `btn sm ${edit ? '' : 'on'}`, id: 'br-see', href: at(), 'aria-current': edit ? null : 'true' }, icon('eye', 's16'), w('br.preview')), may.ok && !out && !proposed ? h('a', { class: `btn sm ${edit ? 'on' : ''}`, id: 'br-edit', href: at({ edit: true }), 'aria-current': edit ? 'true' : null }, icon('draft', 's16'), w('br.edit')) : null), also ?? null),
    // one line that says what this text is
    old ? h('p', { class: 'small', id: 'br-frozen' }, icon('lock', 's16'), ` ${w('br.frozen', { v: old.v, when: dayTime(old.at) })} `, old.revoked ? h('span', { class: 'bad' }, `${w('br.revokedOn', { who: person(d, old.revoked.by).name, when: ago(old.revoked.at) })}${old.revoked.why ? ` “${old.revoked.why}”` : ''} `) : null, newest && String(newest.v) !== String(old.v) ? w('br.newer', { v: newest.v }) : null, ' ', h('a', { href: at() }, w('br.toNewest')))
      : working ? h('p', { class: 'small', id: 'br-working' }, approved ? w('br.working', { v: approved.v }) : w(`${word}.workingFirst`), !can.ok ? ` ${w(can.why, { who: person(d, can.who).name })}` : null, d.live && !edit ? [' ', savedEl(it)] : null)
        : state === 'draft' ? h('p', { class: 'small', id: 'br-working' }, w(`${word}.workingFirst`)) : !may.ok ? h('p', { class: 'small muted', id: 'br-readonly' }, icon('lock', 's16'), ` ${w(may.why, { who: person(d, may.who).name })}`)
          : state === 'revoked' && newest?.revoked ? h('p', { class: 'small bad', id: 'br-revoked' }, `${w('br.revokedOn', { who: person(d, newest.revoked.by).name, when: ago(newest.revoked.at) })}${newest.revoked.why ? ` “${newest.revoked.why}”` : ''}`) : null,
    doing?.some(Boolean) ? h('div', { class: 'actions' }, doing) : null);
  return h('section', { class: 'tst-one tst-trace br-mid', 'aria-label': it.name }, head,
    h('div', { class: 'tst-scroll pad', 'data-scroll': 'mid' },
      clash ? h('div', { class: 'br-det', id: 'br-clash' }, h('p', { class: 'small bad', role: 'alert' }, w('br.clash', { who })), theirs ? h('details', { open: true }, h('summary', null, w('br.theirs', { who })), diffEl(shownText(d, p, it, theirs.content), text, 'br-clash-diff')) : null) : null,
      proposed ? proposalCard(ctx, it, { title: false }) : null,
      working && newest && !edit ? h('details', { class: 'br-det', id: 'br-diff-d' }, h('summary', null, w('br.diffTo', { v: newest.v })), diffEl(shownText(d, p, it, newest.content), text, 'br-diff')) : null,
      edit ? editor(ctx, it, text) : !text.trim() ? h('p', { class: 'muted' }, w('br.empty')) : body ? body(text, x) : mdOf(ctx, text, { line: x.line })));
}

const row = (k, ...v) => [h('dt', null, k), h('dd', null, v)];
function markConflict(others, mark) {
  const go = btn(w('br.mark'), { kind: 'sm', icon: 'warn', id: 'br-fight-mark', disabled: true, onClick: () => mark(pick.value) });
  const pick = h('select', { class: 'select sm', id: 'br-fight-pick', onChange: () => { go.disabled = !pick.value; } }, h('option', { value: '' }, w('br.markChoose')), others.map((n) => h('option', { value: n.id }, n.name)));
  return h('div', { class: 'field br-mark' }, h('label', { class: 'small', for: 'br-fight-pick' }, w('br.markAsk')), pick, go);
}
// what stands beside every item: version and approval, source and who; where it is used; links; its versions; and taking it away.
// first: what a page puts on top. top: more facts. more: after "Used by"
export function itemSide(ctx, it, x, { first, top, more, usedBy } = {}) {
  const { d, p, route } = ctx, co = route.company;
  const may = mayEdit(d, it, p), can = mayApprove(d, it, p), notes = inScope(d, p), up = V.updatedOf(it), out = ['archived', 'retired'].includes(it.status);
  const pr = { project: p.id, kind: it.kind, id: it.id }, approved = V.latestApproved(it);
  const links = it.kind === 'brain' ? linksOf(it, notes) : [], backs = it.kind === 'brain' ? backlinks(it, notes) : [];
  const note = (n) => h('a', { href: url.item(co, p.id, n) }, n.name);
  const free = may.ok && !out && !it.draft?.proposed;
  const fights = (it.conflicts ?? []).map((id) => notes.find((n) => n.id === id)).filter(Boolean);
  // the notes it may be marked against: a person says so, nothing finds it
  const others = it.kind === 'brain' && may.ok && !out ? notes.filter((n) => n.id !== it.id && !fights.includes(n) && n.status !== 'archived').sort((a, b) => a.name.localeCompare(b.name)) : [];
  const vs = historyOf(it), asked = it.kind === 'brain' ? (d.brainQuestions?.[p.id] ?? []).filter((q) => !q.retired && q.expect.ref?.id === it.id) : [];
  return h('aside', { class: 'tst-side br-side', 'aria-label': w('br.about') }, h('div', { class: 'tst-scroll', 'data-scroll': 'side' }, first ?? null,
    h('section', { id: 'br-facts' }, h('dl', { class: 'br-kv' }, row(w('br.f.approval'), approved ? w('br.approvedBy', { v: approved.v, who: person(d, approved.approval.by).name }) : w('br.noneApproved')), row(w('res.f.source'), sourceEl(ctx, it.source)), top, row(w('res.f.scope'), scopeWord(d, it)), row(w('br.f.owner'), it.owner ? person(d, it.owner).name : '—'), row(w('br.f.updated'), up ? h('span', { title: dayTime(up.at) }, ago(up.at)) : '—'))),
    h('section', { class: 'tst-sec', id: 'br-used' }, h('h3', null, w('br.usedBy')), usedBy ?? usesEl(ctx, usesOf(d, p, it.kind, it.id)), asked.length ? h('p', { class: 'small' }, `${w('ts.knowledge')}: `, asked.map((q, i) => [i ? ', ' : '', h('a', { href: url.page(co, p.id, 'testing', `knowledge/${q.id}`) }, q.id)])) : null),
    more,
    it.kind === 'brain' ? h('section', { class: 'tst-sec' }, h('h3', null, w('br.links')), links.length ? h('ul', { class: 'plain small', id: 'br-links' }, links.map((l) => (l.id ? h('li', { class: 'br-link' }, note(notes.find((n) => n.id === l.id)), free ? h('button', { type: 'button', class: 'icon-btn', 'data-unlink': l.id, 'aria-label': w('br.unlink', { name: notes.find((n) => n.id === l.id).name }), title: w('br.unlinkTip'), onClick: () => act('brUnlink', { ...pr, to: l.id }) }, icon('close', 's16')) : null) : h('li', { class: 'muted' }, l.restricted ? w('br.link.restricted') : [l.missing, ' ', maker(d, p) ? btn(w('br.make'), { kind: 'sm ghost', onClick: () => makeNote(ctx, l.missing) }) : null])))) : h('p', { class: 'small muted' }, w('br.links.none')),
      backs.length ? [h('h3', null, w('br.backlinks')), h('ul', { class: 'plain small', id: 'br-backs' }, backs.map((n) => h('li', null, note(n))))] : null, h('a', { class: 'small', id: 'br-to-graph', href: url.page(co, p.id, 'brain', `graph/note:${it.id}/around`) }, w('br.toGraph'))) : null,
    h('section', { class: 'tst-sec' }, h('h3', null, w('res.versions')), vs.length ? h('ol', { class: 'plain small br-vers', id: 'br-vers' }, vs.map((v) => h('li', { 'aria-current': String(x.version) === String(v.v) ? 'true' : null }, h('a', { href: url.item(co, p.id, { ...it, version: v.v }, { from: x.from, run: x.run }), 'data-v': v.v }, `v${v.v}`), stateMark(V.versionState(it, v.v)), h('span', { class: 'muted' }, `${v.change ?? ''} · ${person(d, v.by).name}, ${ago(v.at)}`)))) : h('p', { class: 'small muted' }, w('br.vers.none')),
      (it.rejected ?? []).map((r) => h('p', { class: 'small muted' }, w('br.rejectedOn', { who: person(d, r.by).name, when: ago(r.at) }), r.why ? ` “${r.why}”` : ''))),
    fights.length || others.length ? h('section', { class: 'tst-sec', id: 'br-fights' }, fights.length ? h('h3', null, w('br.conflicts')) : null, fights.map((n) => h('p', { class: 'small st wait' }, icon('warn', 's16'), h('span', null, note(n)), may.ok ? btn(w('br.agree'), { kind: 'sm ghost', onClick: () => act('brConflict', { project: p.id, a: it.id, b: n.id, on: false }) }) : null)), others.length ? markConflict(others, (b) => act('brConflict', { project: p.id, a: it.id, b })) : null) : null,
    h('section', { class: 'tst-sec br-away' },
      can.ok && approved && !out ? whyAsk(`revoke/${it.id}`, { label: w('br.revoke', { v: approved.v }), ask: w('br.revokeWhy'), go: w('br.revokeDo'), icon: 'block', id: 'br-revoke', onSend: (why) => act('brRevoke', { ...pr, why }) }) : null,
      out ? (may.ok ? btn(w('br.back'), { kind: 'sm', icon: 'undo', id: 'br-bring', onClick: () => act('brBack', pr) }) : null) : removeBtn(ctx, { kind: it.kind, id: it.id }, { id: 'br-aside', after: (r) => { if (r.does === 'delete') go(url.page(co, p.id, it.kind === 'brain' ? 'brain' : 'skills', it.kind === 'file' ? 'files' : undefined), { replace: true }); } }))));
}
export { row as kvRow };
