// Project settings, basic: name, description, owner with Save and Cancel, each wrong value refused beside its field;
// archive with a confirmation. The groups that are planned are named and open nothing.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, field, stateChip, soonTag } from '../ui/parts.js';
import { confirmDialog, toast } from '../ui/overlays.js';
import { ago } from '../ui/format.js';
import { dispatch } from '../store.js';
import { deleteForever, mayDelete } from '../projects/deleteForever.js';
import { typed, onUnsaved } from '../ui/typed.js';
import { url, nextUrl, go } from '../router.js';
import { w } from '../words.js';
import { fillWords } from '../workflow/fill.js';
import { assess, canEdit, myRole, projectsOf, person } from '../model.js';

const GROUPS = [
  { id: 'general', word: 'settings.g.general' },
  { id: 'access', word: 'settings.g.access', soon: true },
  { id: 'models', word: 'settings.g.models', soon: true },
  { id: 'approval', word: 'settings.g.approval', soon: true },
  { id: 'storage', word: 'settings.g.storage', soon: true },
  { id: 'archive', word: 'settings.g.archive' },
];

const sent = {}; // what was sent: a save the server refused is in the form again, with the reason
onUnsaved(['saveSettings'], ({ project, why }) => { if (sent[project]) { form[project] = Object.assign(sent[project], { unsaved: why }); delete sent[project]; } });
const form = {}; // project id → { name, description, owner, errors, banner } while being edited

export function renderSettings(ctx) {
  const { d, p, route } = ctx;
  const group = GROUPS.find((g) => g.id === route.sub && !g.soon) ?? GROUPS[0];
  const co = d.companies.find((c) => c.id === p.company);
  const editable = canEdit(d, p);
  const a = assess(d, p);

  const sub = h('nav', { class: 'subnav', 'aria-label': w('settings.title') }, GROUPS.map((g) => (g.soon ? h('span', { class: 'later', 'aria-disabled': 'true', 'data-soon': g.id, title: w('soon.tip') }, w(g.word), soonTag()) : h('a', {
    href: url.page(route.company, p.id, 'settings', g.id === 'general' ? undefined : g.id), class: g.id === group.id ? 'on' : '', 'aria-current': g.id === group.id ? 'page' : null,
  }, w(g.word)))));

  const pane = group.id === 'archive' ? archive(ctx, editable) : general(ctx, co, editable);

  return h('div', { class: 'page narrow' },
    h('div', { class: 'head' },
      h('a', { class: 'icon-btn back', href: url.page(route.company, p.id, ctx.home), 'aria-label': w('ov.toOverview'), title: w('ov.toOverview') }, icon('back')),
      h('div', null, h('h1', { tabindex: '-1' }, w('settings.title')), h('p', { class: 'lead small' }, p.name)),
      stateChip(a.state, a.fill ? fillWords(a.fill) : null),
      h('span', { class: 'grow' }),
      a.next.action.kind === 'none' ? null : h('a', { class: 'btn', id: 'set-next', href: nextUrl(route.company, p, a.next.action, ctx.home), title: a.next.why }, icon('next', 's16'), `${w('settings.next')}: ${a.next.title}`)),
    a.blockers.length ? h('p', { class: 'small ink2', style: { marginTop: '8px' } }, `${w('settings.blockedBy')} ${a.blockers.map((b) => b.what).join('; ')}.`) : null,
    h('div', { class: 'settings-grid' }, sub, pane));
}

function general(ctx, co, editable) {
  const { d, p } = ctx;
  // live: whom the owner may give it to, as the server says; anybody else sees who owns it
  const people = d.live ? (p.live.owners ?? [person(d, p.owner)]).map((x) => ({ ...x, title: 'Engineer' })) : Object.values(d.people).filter((x) => x.companies.includes(p.company));
  const f = typed(form, p.id, { name: p.name, description: p.description ?? '', owner: p.owner }); f.errors ??= {}; f.banner ??= null;
  const sec = h('section', { class: 'panel', 'aria-labelledby': 'gen-t' });
  const changed = () => f.name !== p.name || f.description !== (p.description ?? '') || f.owner !== p.owner;

  const validate = (which) => {
    const e = {};
    const name = f.name.trim();
    if (name.length < 3 || name.length > 60) e.name = w('settings.err.name');
    else if (projectsOf(d, p.company).some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) e.name = w('settings.err.nameTaken', { company: co.name });
    if (f.description.length > 160) e.description = w('settings.err.desc', { n: f.description.length });
    if (!people.some((x) => x.id === f.owner)) e.owner = w('settings.f.ownerHelp', { company: co.name });
    if (which) { f.errors = { ...f.errors, [which]: e[which] }; return !e[which]; }
    f.errors = e;
    return !Object.keys(e).length;
  };

  const draw = (focus) => {
    const nameIn = h('input', { class: 'input', id: 'set-name', value: f.name, disabled: !editable, 'aria-invalid': f.errors.name ? 'true' : 'false', 'aria-describedby': f.errors.name ? 'set-name-err set-name-help' : 'set-name-help',
      onInput: (e) => { f.name = e.target.value; if (f.errors.name) { validate('name'); draw('set-name'); } else foot(); } });
    const descIn = h('textarea', { class: 'textarea', id: 'set-desc', rows: 2, value: f.description, disabled: !editable, 'aria-invalid': f.errors.description ? 'true' : 'false', 'aria-describedby': f.errors.description ? 'set-desc-err set-desc-help' : 'set-desc-help',
      onInput: (e) => { f.description = e.target.value; if (f.errors.description || f.description.length > 160) { validate('description'); draw('set-desc'); } else foot(); } });
    const ownerIn = h('select', { class: 'select', id: 'set-owner', disabled: !editable, onChange: (e) => { f.owner = people.find((x) => String(x.id) === e.target.value)?.id ?? e.target.value; validate('owner'); draw('set-owner'); } },
      people.map((x) => h('option', { value: x.id, selected: x.id === f.owner }, `${x.name} · ${x.title}`)));
    const footEl = h('div', { class: 'form-foot' });
    function foot() {
      fill(footEl,
        h('span', { class: 'small muted' }, changed() ? '' : w('settings.noChange')),
        h('span', { class: 'grow' }),
        btn(w('settings.cancel'), { disabled: !changed(), onClick: () => { Object.assign(f, { name: p.name, description: p.description ?? '', owner: p.owner, errors: {}, banner: null, unsaved: null }); renderAgain('set-name'); } }),
        btn(w('settings.save'), { kind: 'primary', disabled: !editable || !changed(), onClick: save }));
    }
    function save() {
      if (!validate()) { f.banner = w('settings.err.form'); draw(f.errors.name ? 'set-name' : f.errors.description ? 'set-desc' : 'set-owner'); return; }
      f.unsaved = null; sent[p.id] = f; delete form[p.id];
      dispatch('saveSettings', { project: p.id, name: f.name.trim(), description: f.description.trim(), owner: f.owner });
    }
    foot();
    fill(sec,
      h('div', { class: 'panel-h' }, h('h2', { id: 'gen-t' }, w('settings.g.general'))),
      h('p', { class: 'small muted', style: { padding: '0 18px' } }, w('settings.general.lead')),
      !editable ? h('div', { style: { padding: '12px 18px 0' } }, h('div', { class: 'banner info' }, icon('lock'), w('settings.readonly', { role: w(`role.${myRole(d, p)}`).toLowerCase() }))) : null,
      f.banner && Object.values(f.errors).some(Boolean) ? h('div', { style: { padding: '12px 18px 0' } }, h('div', { class: 'banner bad', role: 'alert' }, icon('warn'), f.banner)) : null,
      f.unsaved ? h('div', { style: { padding: '12px 18px 0' } }, h('div', { class: 'banner bad', role: 'alert', id: 'set-unsaved' }, icon('warn'), `${w('wf.notSaved')}: ${f.unsaved}`)) : null,
      h('div', { class: 'form' },
        field({ id: 'set-name', label: w('settings.f.name'), help: w('settings.f.nameHelp'), error: f.errors.name, control: nameIn }),
        field({ id: 'set-desc', label: w('settings.f.description'), help: `${w('settings.f.descriptionHelp')} ${f.description.length}/160`, error: f.errors.description, control: descIn }),
        field({ id: 'set-owner', label: w('settings.f.owner'), help: w('settings.f.ownerHelp', { company: co.name }), error: f.errors.owner, control: ownerIn })),
      footEl);
    if (focus) document.getElementById(focus)?.focus();
  };
  const renderAgain = (focus) => { draw(); if (focus) document.getElementById(focus)?.focus(); };
  draw();
  return sec;
}

function archive(ctx, editable) {
  const { d, p, route } = ctx;
  const sec = h('section', { class: 'panel', 'aria-labelledby': 'arc-t' },
    h('div', { class: 'panel-h' }, h('h2', { id: 'arc-t' }, w('settings.g.archive'))),
    h('div', { class: 'panel-b', style: { display: 'grid', gap: '14px' } },
      h('p', { class: 'ink2' }, w('settings.archive.lead')),
      p.archived
        ? [h('div', { class: 'banner info' }, icon('archive'), `${w('settings.archive.isArchived', { when: ago(p.archivedAt) })} ${person(d, p.archivedBy).name}.`),
          h('div', null, btn(w('settings.archive.restore'), { kind: 'primary', icon: 'archive', disabled: !['owner', 'editor'].includes(myRole(d, p)), onClick: () => dispatch('restore', { project: p.id }) })),
          mayDelete(d, p) ? [h('p', { class: 'ink2' }, w('settings.archive.delLead')), h('div', null, btn(w('list.delete'), { kind: 'danger', icon: 'trash', id: 'set-delete', onClick: () => deleteForever(p, { onGone: () => go(url.projects(route.company)) }) }))] : null]
        : h('div', null, btn(w('settings.archive.do'), { kind: 'danger', icon: 'archive', disabled: !editable, onClick: () => confirmDialog({
          title: w('settings.archive.ask', { name: p.name }), body: w('settings.archive.askBody'), confirm: w('settings.archive.confirm', { name: p.name }), danger: true,
          onConfirm: async () => { const done = await dispatch('archive', { project: p.id }); if (!done?.error) go(url.projects(route.company)); }, // refused: the person stays here and reads why
        }) }))));
  return sec;
}
