// What a step is bound to (RESOURCES.md, addendum page 7): Executor · Skill · Project Brain · Tools · Checks, as chips that open the
// very item in one shared panel and come back to the same step; Replace version shows the difference first; Edit step binds and
// unbinds from the one catalogue; Ask for a tool puts a proposed tool in the registry and binds it.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { pickList, popover, toast } from '../ui/overlays.js';
import { dispatch } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { dayTime } from '../ui/format.js';
import * as R from '../resources.js';
import { modeOf } from '../mode.js';
import { look } from '../brain/scope.js';
import { stateMark, shownText } from '../brain/parts.js';
import { offer, sectionList, proposeFor } from '../skills/bind.js';
import { usable } from '../brain/versions.js';
import { checkText } from './contract.js';

const IC = { tool: 'tool', skill: 'book', brain: 'brain' };
const scopeWord = (d, it) => { const s = it?.scope ?? { level: 'platform' }; return s.level === 'platform' ? w('res.scope.platform') : s.level === 'company' ? w('res.scope.company', { name: d.companies.find((c) => c.id === s.id)?.name ?? s.id }) : w('res.scope.project', { name: d.projects[s.id]?.name ?? s.id }); };
const verWord = (r, it) => (r.version == null ? (it?.here ? w('res.here') : w('res.proposed')) : `v${r.version}`);

// a chip: kind, name, pinned version (a section of a skill), and a mark when a newer version exists or it cannot be found
export function chip(ctx, m, n, r, i) {
  const { d, p, route } = ctx;
  const res = R.resolve(d, r, { project: p.id });
  const it = res.item;
  const newer = R.newerThan(d, r);
  const sec = r.section && it ? R.sectionsOf(R.latestOf(it)?.content).find((s) => s.id === r.section)?.title ?? r.section : null;
  // the state of the version it holds, not of the newest: an old approved version stays approved while a new one is written
  const status = it && !res.restricted ? (r.kind === 'tool' ? it.status : look(d, p, r).state) : null;
  const label = res.restricted ? w('res.restricted', { name: it.name }) : it ? `${it.name} ${verWord(r, it)}${sec ? ` · ${sec}` : ''}` : R.refText(r);
  return h('a', { class: `res-chip ${res.ok ? '' : 'bad'} ${status && status !== 'approved' && status !== 'here' ? 'wait' : ''}`, id: `chip-${n.id}-${r.kind}-${i}`, href: url.wf(route.company, p.id, { fold: route.wf?.fold, step: n.id, res: r }),
    title: `${R.refText(r)}${res.ok ? '' : ` · ${w('res.missing')}`}`, 'aria-label': `${w(`res.kind.${r.kind}`)}: ${label}${newer ? `. ${w('res.newer', { v: newer.v })}` : ''}${status && status !== 'approved' && status !== 'here' ? `. ${w(r.kind === 'tool' ? `res.status.${status}` : `br.state.${status}`)}` : ''}` },
  icon(IC[r.kind], 's16'), h('span', { class: 'nm' }, label),
  status && status !== 'approved' && status !== 'here' && res.ok ? h('span', { class: 'mk wait' }, w(r.kind === 'tool' ? `res.status.${status}` : `br.state.${status}`)) : null,
  r.optional ? h('span', { class: 'mk muted' }, w('bd.isOptional')) : null,
  newer ? h('span', { class: 'mk' }, w('res.newer', { v: newer.v })) : null,
  !res.ok ? h('span', { class: 'mk bad' }, w('res.missing')) : null);
}

export function executorWord(d, n) {
  const ex = R.executorOf(n);
  if (ex === 'person') return n.who ? w('res.ex.personWho', { name: person(d, n.who).name }) : w('res.ex.person');
  if (ex === 'touchstone') return w(n.type === 'tool' ? 'res.ex.touchstoneTool' : 'res.ex.touchstone');
  return w(`res.ex.${ex}`);
}

// the bindings of a step as the inspector shows them; a kind of step that has no use for a field does not show it
export function bindingsLook(ctx, m, n, H, part = 'rest') {
  const { d } = ctx;
  const mode = modeOf(ctx.p);
  const b = R.bindingsOf(d, n);
  const takesSkill = ['agent'].includes(n.type) || b.skill;
  const takesBrain = ['agent', 'code', 'branch'].includes(n.type) && (n.type === 'agent' || b.brain.length);
  const takesTools = ['agent', 'tool'].includes(n.type) || b.tools.length;
  const row = (k, v) => h('div', { class: 'bind-row', 'data-bind': k }, h('span', { class: 'k' }, w(`res.f.${k}`)), h('div', { class: 'v' }, v));
  if (part === 'executor') return h('section', { class: 'ins-sec binds' }, row('executor', h('span', null, executorWord(d, n))));
  if (mode.contract && !takesSkill && !takesBrain) return null; // its checks stand in the contract
  return h('section', { class: 'ins-sec binds' },
    takesSkill ? row('skill', b.skill ? chip(ctx, m, n, b.skill, 0) : h('span', { class: 'muted' }, w('res.none.skill'))) : null,
    takesBrain ? row('brain', b.brain.length ? h('div', { class: 'chips' }, b.brain.map((r, i) => chip(ctx, m, n, r, i))) : h('span', { class: 'muted' }, w('res.none.brain'))) : null,
    takesTools && mode.tools ? row('tools', h('div', { class: 'chips' }, b.tools.map((r, i) => chip(ctx, m, n, r, i)), m.editable ? h('button', { type: 'button', class: 'link-btn small', id: `ask-tool-${n.id}`, onClick: () => H.askTool(n.id) }, icon('plus', 's16'), w('res.askTool')) : null)) : null,
    mode.contract ? null : b.checks.length || ['agent', 'tool', 'human'].includes(n.type) ? row('checks', b.checks.length ? h('ul', { class: 'checks' }, b.checks.map((c) => h('li', null, checkText(c)))) : h('span', { class: 'muted' }, w('res.none.checks'))) : null);
}

const moves = new Map(), found = new Map();
// the one panel of an item, opened from a chip; Back and Esc return to the same step
export function resPanel(ctx, m, n, r0, H) {
  const { d, p, route } = ctx;
  // the step's reference as it is now, not as the address was written: after Replace and an undo it reads the version the step holds
  const held = R.refsOf(d, n).find((x) => x.kind === r0.kind && x.id === r0.id) ?? null;
  // opened from a test run: the version that run was pinned to, whatever the step holds now
  const ran = r0.run ? (d.testRuns ?? []).find((x) => x.id === r0.run && x.project === p.id)?.pin.refs.filter((x) => x.step === n.id).map((x) => R.parseRef(x.ref)).find((x) => x.kind === r0.kind && x.id === r0.id) : null;
  const r = ran ?? held ?? r0;
  const res = R.resolve(d, r, { project: p.id });
  const it = R.itemOf(d, r.kind, r.id);
  const back = url.wf(route.company, p.id, { fold: route.wf?.fold, step: n.id });
  const headEl = h('div', { class: 'ins-h' },
    h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon(IC[r.kind], 's16'), h('span', null, w(`res.kind.${r.kind}`)), h('span', { class: 'muted' }, ` · ${w('res.from', { step: n.name })}`)), h('h2', { id: 'ins-title', tabindex: '-1' }, it ? (res.restricted ? w('res.restricted', { name: it.name }) : it.name) : R.refText(r))),
    h('a', { class: 'btn sm ghost res-back', id: 'res-back-2', href: back }, icon('back', 's16'), w('res.back', { step: n.name })),
    h('a', { class: 'icon-btn', id: 'res-back', href: back, 'aria-label': w('res.back', { step: n.name }), title: `${w('res.back', { step: n.name })} (Esc)` }, icon('close')));
  const wrap = (...kids) => h('div', { class: 'ins res', 'data-ins': `res:${R.refText(r)}`, onKeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); go(back); } } }, headEl, ...kids);
  if (!it) return wrap(h('p', { class: 'st block' }, icon('block', 's16'), w('res.notFound', { ref: R.refText(r) })));
  if (res.restricted) return wrap(h('p', { class: 'small ink2' }, w('res.restrictedWhy', { scope: scopeWord(d, it) })));
  const pinned = r.version != null ? (it.versions ?? []).find((v) => String(v.v) === String(r.version)) : null;
  const newer = R.newerThan(d, r);
  const used = R.usedBy(d, r.kind, r.id);
  const replacing = H.replacing?.() === R.refText(r);
  const diff = newer ? R.diffOf(d, r, newer.v) : null;
  // the other steps that hold the same version: this one is ticked, the rest a person ticks
  const mates = r.kind === 'tool' ? [] : m.g.nodes.filter((x) => R.refsOf(d, x).some((y) => y.kind === r.kind && y.id === r.id && String(y.version) === String(r.version)));
  const mk = `${p.id}/${n.id}/${R.refText(r)}`; if (!moves.has(mk)) moves.set(mk, new Set([n.id]));
  const go2 = moves.get(mk);
  const moved = ran && String(held?.version ?? '') !== String(ran.version ?? '');
  return wrap(
    ran ? h('p', { class: 'small res-of', id: 'res-of' }, h('a', { href: url.page(route.company, p.id, 'testing', `run/${r0.run}`) }, r0.run), ` ${w('res.ofRun')}`, moved ? ` ${held ? w('res.ofRunNow', { v: held.version }) : w('res.ofRunGone')}` : '') : null,
    r.kind === 'tool' ? null : h('p', null, h('a', { class: 'btn sm', id: 'res-open', href: url.item(route.company, p.id, r, ran ? { run: r0.run } : { from: n.id }) }, icon(IC[r.kind], 's16'), w(r.kind === 'brain' ? 'res.openPageBrain' : 'res.openPageSkill'))),
    h('dl', { class: 'kv' },
      h('dt', null, w('res.f.version')), h('dd', null, r.version == null ? (it.here ? it.versionSaid : w('res.proposedLong')) : w('res.pinned', { v: r.version }), newer ? h('span', { class: 'mk' }, ` · ${w('res.newer', { v: newer.v })}`) : null),
      h('dt', null, w('res.f.status')), h('dd', null, r.kind === 'tool' ? R.toolWord(it) : stateMark(look(d, p, r).state)),
      h('dt', null, w('res.f.scope')), h('dd', null, it.usedIn ?? scopeWord(d, it)),
      h('dt', null, w('res.f.source')), h('dd', null, it.stands ?? sourceWord(d, it)),
      r.section ? [h('dt', null, w('res.f.section')), h('dd', null, R.sectionsOf(pinned?.content).find((s) => s.id === r.section)?.title ?? r.section)] : null,
      r.kind === 'tool' && it.io ? [h('dt', null, w('res.f.io')), h('dd', null, `${(it.io.in ?? []).map((x) => x.name).join(', ') || '—'} → ${it.io.out?.name ?? '—'}`)] : null),
    newer && m.editable && !moved ? h('section', { class: 'ins-sec res-replace' },
      replacing && diff ? [
        h('h3', null, w('res.diffTitle', { from: r.version, to: newer.v }), h('span', { class: 'count' }, w('res.diffCount', { a: diff.added, r: diff.removed }))),
        h('p', { class: 'small ink2' }, `${person(d, newer.by).name} · ${dayTime(newer.at)} · ${newer.change}`),
        h('pre', { class: 'res-diff', id: 'res-diff' }, diff.lines.filter((x, i, a) => x.op !== ' ' || a.slice(Math.max(0, i - 1), i + 2).some((y) => y.op !== ' ')).map((x) => h('span', { class: `dl ${x.op === '+' ? 'add' : x.op === '-' ? 'del' : ''}` }, `${x.op} ${x.text}\n`))),
        mates.length > 1 ? h('fieldset', { class: 'res-mates', id: 'res-mates' }, h('legend', null, w('res.moveSteps')), mates.map((x) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', id: `mate-${x.id}`, checked: go2.has(x.id), onChange: (e) => { e.target.checked ? go2.add(x.id) : go2.delete(x.id); } }), ` ${x.name}`))) : null,
        h('div', { class: 'actions' }, btn(w('res.useNewer', { v: newer.v }), { kind: 'sm', icon: 'check', id: 'res-use', onClick: () => { const out = dispatch('wfReplaceRef', { project: p.id, step: n.id, from: r, toVersion: newer.v, ...(mates.length > 1 ? { steps: [...go2] } : {}) }); if (out.error) toast(out.error); else { moves.delete(mk); H.replacing?.(null); go(url.wf(route.company, p.id, { fold: route.wf?.fold, step: n.id, res: { ...r, version: newer.v } })); } } }),
          btn(w('shell.cancel'), { kind: 'sm', id: 'res-cancel', onClick: () => H.replacing?.(null) })),
        h('p', { class: 'tiny muted' }, w('res.replaceNote'))]
        : [h('p', { class: 'small' }, w('res.newerSay', { v: newer.v, change: newer.change })), btn(w('res.replace'), { kind: 'sm', icon: 'diff', id: 'res-replace', onClick: () => H.replacing?.(R.refText(r)) })]) : null,
    h('section', { class: 'ins-sec' }, h('h3', null, r.version == null ? w('res.spec') : w('res.content', { v: r.version })),
      r.kind === 'tool' ? h('p', { class: 'small' }, it.purpose ?? '') : h('pre', { class: 'res-text' }, shownText(d, p, { ...it, kind: r.kind }, res.content ?? pinned?.content ?? ''))),
    h('section', { class: 'ins-sec' }, h('h3', null, w('res.versions'), h('span', { class: 'count' }, String(it.versions?.length ?? 0))),
      it.versions?.length ? h('ul', { class: 'res-vers' }, R.versionsOf(it).reverse().map((v) => h('li', { class: String(v.v) === String(r.version) ? 'on' : '' }, h('b', null, `v${v.v}`), h('span', null, v.change), h('span', { class: 'muted' }, `${person(d, v.by).name} · ${dayTime(v.at)}`)))) : h('p', { class: 'small muted' }, w('res.noVersions'))),
    h('section', { class: 'ins-sec' }, h('h3', null, w('res.usedBy'), h('span', { class: 'count' }, String(used.length))),
      h('ul', { class: 'res-used' }, used.map((u) => h('li', null, u.step ? `${u.projectName} · ${u.stepName}${u.version != null ? ` · v${u.version}` : ''}${u.section ? ` · ${u.section}` : ''}` : w('res.usedAgent', { agent: u.agentName, v: u.version }))))),
    r.kind === 'tool' ? h('p', { class: 'small muted' }, w('res.page.tool')) : null);
}
function sourceWord(d, it) {
  const s = it.source ?? {};
  if (s.kind === 'file') return w('res.src.file', { file: s.file, who: person(d, s.by).name });
  if (s.kind === 'message') return w('res.src.message', { who: person(d, s.by).name, thread: d.threads[s.thread]?.title ?? s.thread });
  if (s.kind === 'person') return w('res.src.person', { who: person(d, s.by).name });
  if (s.kind === 'step') return w('res.src.step', { who: person(d, s.by).name });
  if (s.kind === 'agent') return w('res.src.agent', { who: s.by ?? '' });
  if (s.kind === 'agent-lab') return w('res.src.lab');
  return w('res.src.registry');
}

// Edit step: bind and unbind from the one catalogue (search, version, status, scope); the executor; the checks
export function bindingsEdit(ctx, f, n, redraw) {
  const { d, p } = ctx;
  const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);
  const pick = (anchor, kind, onPick) => {
    // a Skill or note: only what is approved, and how many wait for it
    const can = kind === 'tool' ? null : offer(d, p, kind);
    const items = (can ? can.rows.map((x) => x.item) : R.catalogue(d, [kind]).filter((it) => R.canRead(d, it, p.id) && R.fits(it, p)))
      .map((it) => { const last = can ? it.versions.findLast((v) => usable(it, v)) : R.latestOf(it); return { id: it.id, text: it.name, sub: `${last ? `v${last.v}` : w('res.proposed')} · ${can ? w(`${kind === 'brain' ? `br.type.${it.type}` : 'res.status.approved'}`) : w(`res.status.${it.status}`)} · ${scopeWord(d, it)}`, icon: IC[kind], v: last?.v ?? null }; });
    const el = pickList({ label: w(`res.pick.${kind}`), search: true, placeholder: w('res.search'), items, empty: (q) => w('res.noMatch', { q }), onPick: (it) => onPick(R.ref(kind, it.id, it.v)) });
    if (can?.waiting) el.append(h('p', { class: 'small muted pop-note' }, w('bd.waiting', { n: can.waiting })));
    popover(anchor, el, { align: 'right' }); el.focusFirst();
  };
  const bound = (r, i, list) => h('li', { class: 'bound' }, icon(IC[r.kind], 's16'), h('span', null, `${R.itemOf(d, r.kind, r.id)?.name ?? r.id} ${verWord(r)}${r.section ? ` · ${r.section}` : ''}`),
    h('button', { type: 'button', class: 'icon-btn sm', id: `unbind-${r.kind}-${i}`, 'aria-label': w('res.unbind', { name: R.itemOf(d, r.kind, r.id)?.name ?? r.id }), title: w('res.unbind', { name: R.itemOf(d, r.kind, r.id)?.name ?? r.id }), onClick: () => { list.splice(i, 1); redraw(); } }, icon('close', 's16')));
  // a Skill or note as the step holds it: which approved version, which part of it, and whether the step can do without
  const held = (r, i, list, put) => {
    const x = look(d, p, r), it = x.item, name = it?.name ?? w('br.state.restricted'), vs = it ? R.versionsOf(it).filter((v) => usable(it, v) || String(v.v) === String(r.version)).reverse() : [], secs = x.version ? sectionList(r.kind, x.version.content ?? '') : [], id = `bd-${r.kind}-${i}`;
    const set = (patch) => { const y = { ...r, ...patch }; for (const k of ['section', 'optional']) if (!y[k]) delete y[k]; put(y); redraw(); };
    return h('li', { class: 'bound held', 'data-held': r.id }, h('div', { class: 'held-h' }, icon(IC[r.kind], 's16'), h('b', null, name), x.state !== 'approved' ? stateMark(x.state) : null,
      h('button', { type: 'button', class: 'icon-btn sm', id: `unbind-${r.kind}-${i}`, 'aria-label': w('res.unbind', { name }), title: w('res.unbind', { name }), onClick: () => { list.splice(i, 1); redraw(); } }, icon('close', 's16'))),
    it ? h('div', { class: 'held-f' }, h('select', { class: 'select sm', id: `${id}-v`, 'aria-label': w('bd.version'), onChange: (e) => set({ version: e.target.value }) }, vs.map((v) => h('option', { value: String(v.v), selected: String(v.v) === String(r.version) }, `v${v.v}`))),
      secs.length ? h('select', { class: 'select sm', id: `${id}-s`, 'aria-label': w('bd.section'), onChange: (e) => set({ section: e.target.value || null }) }, h('option', { value: '' }, w('bd.whole')), secs.map((s) => h('option', { value: s.id, selected: s.id === r.section }, s.title))) : null,
      h('select', { class: 'select sm', id: `${id}-r`, 'aria-label': w('bd.need'), onChange: (e) => set({ optional: e.target.value === 'no' }) }, h('option', { value: 'yes', selected: !r.optional }, w('bd.required')), h('option', { value: 'no', selected: !!r.optional }, w('bd.optional')))) : null);
  };
  const key = `${p.id}/${n.id}`, near = found.get(key);
  const skills = f.skill ? [f.skill] : [];
  return [
    field('ed-exec', w('res.f.executor'), h('select', { class: 'input', id: 'ed-exec', onChange: (e) => { f.executor = e.target.value; } }, modeOf(p).executors.map((x) => h('option', { value: x, selected: f.executor === x }, w(modeOf(p).contract ? `res.ct.${x}` : `res.exShort.${x}`))))),
    h('div', { class: 'field' }, h('span', { class: 'lab' }, w('res.f.skill')),
      skills.length ? h('ul', { class: 'bound-list' }, skills.map((r, i) => held(r, i, { splice: () => { f.skill = null; } }, (y) => { f.skill = y; }))) : null,
      btn(skills.length ? w('res.change.skill') : w('res.bind.skill'), { kind: 'sm', icon: 'book', id: 'bind-skill', onClick: (e) => pick(e.currentTarget, 'skill', (r) => { f.skill = r; redraw(); }) })),
    h('div', { class: 'field' }, h('span', { class: 'lab' }, w('res.f.brain')),
      f.brain.length ? h('ul', { class: 'bound-list' }, f.brain.map((r, i) => held(r, i, f.brain, (y) => { f.brain[i] = y; }))) : null,
      btn(w('res.bind.brain'), { kind: 'sm', icon: 'brain', id: 'bind-brain', onClick: (e) => pick(e.currentTarget, 'brain', (r) => { if (!f.brain.some((x) => x.id === r.id)) f.brain.push(r); redraw(); }) }),
      // what the Architect would put there: notes with the same words. Nothing is bound before a person adds it
      btn(w('bd.askArch'), { kind: 'sm ghost', icon: 'search', id: 'bd-suggest', onClick: () => { found.set(key, proposeFor(d, p, { ...n, brain: f.brain })); redraw(); } }),
      near ? h('div', { class: 'bd-near', id: 'bd-near' }, near.filter((x) => !f.brain.some((y) => y.id === x.ref.id)).length ? [h('span', { class: 'small' }, w('bd.offerH')), near.filter((x) => !f.brain.some((y) => y.id === x.ref.id)).map((x) => h('p', { class: 'small' }, h('b', null, `${R.itemOf(d, 'brain', x.ref.id)?.name} v${x.ref.version}`), h('span', { class: 'muted' }, ` ${w('bd.offerWhy', { words: x.words.join(', ') })}`), btn(w('bd.offerAdd'), { kind: 'sm', id: `bd-add-${x.ref.id}`, onClick: () => { f.brain.push(R.ref('brain', x.ref.id, x.ref.version)); redraw(); } })))] : h('p', { class: 'small muted' }, w('bd.askArchNone'))) : null),
    n.type !== 'tool' && modeOf(p).tools ? h('div', { class: 'field' }, h('span', { class: 'lab' }, w('res.f.tools')),
      f.tools.length ? h('ul', { class: 'bound-list' }, f.tools.map((r, i) => bound(r, i, f.tools))) : null,
      btn(w('res.bind.tool'), { kind: 'sm', icon: 'tool', id: 'bind-tool', onClick: (e) => pick(e.currentTarget, 'tool', (r) => { if (!f.tools.some((x) => x.id === r.id)) f.tools.push(r); redraw(); }) })) : null,
    modeOf(p).contract ? null : (n.checks ?? []).some((c) => c.exact) ? h('div', { class: 'field', id: 'ed-exact' }, h('ul', { class: 'checks' }, n.checks.filter((c) => c.exact).map((c) => h('li', null, c.text))), h('div', { class: 'help' }, w('ct.byCode'))) : null,
    modeOf(p).contract ? null : field('ed-checks', w('res.f.checks'), h('textarea', { class: 'textarea', id: 'ed-checks', rows: 3, value: f.checks, onInput: (e) => { f.checks = e.target.value; } }), w('res.checksHelp')),
  ];
}

// Ask for a tool: purpose, inputs, outputs, permissions; it enters the registry as proposed and the step is bound to it
const asks = {};
export function askToolForm(ctx, m, n, done) {
  const { p } = ctx;
  const key = `${p.id}/${n.id}`;
  const f = (asks[key] ??= { name: '', purpose: '', inputs: '', outputs: '', permissions: '' });
  let err = null;
  const field = (id, label, control, help) => h('div', { class: 'field' }, h('label', { for: id }, label), control, help ? h('div', { class: 'help' }, help) : null);
  const set = (k) => (e) => { f[k] = e.target.value; };
  const send = () => {
    const out = dispatch('wfAskTool', { project: p.id, step: n.id, tool: { name: f.name, purpose: f.purpose, permissions: f.permissions, inputs: f.inputs.split(',').map((x) => x.trim()).filter(Boolean), outputs: f.outputs.split(',').map((x) => x.trim()).filter(Boolean) } });
    if (out.error) { err = out.error; const el = document.getElementById('ask-err'); if (el) { el.hidden = false; el.textContent = err; } document.getElementById('ask-name')?.focus(); return; }
    delete asks[key];
    done(out.tool);
  };
  return h('form', { class: 'ins editing', 'data-ins': `ask:${n.id}`, onSubmit: (e) => { e.preventDefault(); send(); }, onKeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); delete asks[key]; done(null); } } },
    h('div', { class: 'ins-h' }, h('div', { class: 'grow' }, h('div', { class: 'kind' }, icon('tool', 's16'), h('span', null, w('res.askKind'))), h('h2', { id: 'ins-title', tabindex: '-1' }, w('res.askTitle', { step: n.name })))),
    h('p', { class: 'small muted' }, w('res.askWhat')),
    h('div', { class: 'err', id: 'ask-err', role: 'alert', hidden: true }),
    field('ask-name', w('res.ask.name'), h('input', { class: 'input', id: 'ask-name', value: f.name, onInput: set('name') })),
    field('ask-purpose', w('res.ask.purpose'), h('textarea', { class: 'textarea', id: 'ask-purpose', rows: 2, value: f.purpose, onInput: set('purpose') })),
    field('ask-in', w('res.ask.inputs'), h('input', { class: 'input', id: 'ask-in', value: f.inputs, onInput: set('inputs'), placeholder: w('res.ask.inputsPh') })),
    field('ask-out', w('res.ask.outputs'), h('input', { class: 'input', id: 'ask-out', value: f.outputs, onInput: set('outputs'), placeholder: w('res.ask.outputsPh') })),
    field('ask-perm', w('res.ask.permissions'), h('input', { class: 'input', id: 'ask-perm', value: f.permissions, onInput: set('permissions'), placeholder: w('res.ask.permissionsPh') })),
    h('div', { class: 'ins-foot' }, h('button', { type: 'button', class: 'btn', id: 'ask-cancel', onClick: () => { delete asks[key]; done(null); } }, w('shell.cancel')), h('button', { type: 'submit', class: 'btn primary', id: 'ask-send' }, w('res.ask.send'))));
}
