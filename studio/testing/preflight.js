// What a manual test needs before and during the client's work, said apart: a file (without it the test does not start), what the client
// must be able to do (asked of it first), what it says it cannot do (that step follows its own rule), and evidence (missing: Blocked).
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { w } from '../words.js';
import { btn } from '../ui/parts.js';
import { url } from '../router.js';
import { act, stateMark } from '../brain/parts.js';

const line = (key, [ic, tone], title, ...more) => h('li', { 'data-pre': key }, h('span', { class: `st ${tone}` }, icon(ic, 's16')), h('span', null, h('b', null, title), more.filter(Boolean).map((x) => h('span', { class: 'sub muted' }, x))));
const TONE = { unchecked: ['todo', 'todo'], available: ['link', 'wait'], unavailable: ['block', 'block'], received: ['ok', 'ok'] };

// files: names there · fileLacks: names missing · caps: [{ step, stepName, name, state, onMissing }] · evidence: { asked, lacks: [names] | null }
// context: the pinned sources, when the test holds them
export function preflightEl({ files, fileLacks, caps, evidence, context = null }) {
  return h('ul', { class: 'xt-lacks pre', id: 'xt-pre', 'aria-label': w('pre.h') },
    fileLacks.length ? line('file', ['block', 'block'], w('pre.fileNo', { file: fileLacks.join(', ') }), w('pre.fileNoWhy')) : line('file', ['ok', 'ok'], w(files.length ? 'pre.file' : 'pre.fileNone'), files.join(', ')),
    context ? line('context', ['ok', 'ok'], w('xt.pf.context'), context.length ? w('xt.pf.contextN', { n: context.length }) : w('xt.pf.contextNone'), context.join(', ')) : null,
    caps.length ? caps.map((c) => line(`cap-${c.state}`, TONE[c.state], `${c.name}: ${w(`cap.${c.state}`)}`, c.stepName, c.state === 'unchecked' ? w('pre.capAsk') : c.state === 'unavailable' ? w(`pre.capNo.${c.onMissing ?? 'stop'}`) : c.state === 'available' ? w('cap.word') : null)) : line('cap-none', ['ok', 'ok'], w('pre.capNone')),
    evidence.lacks?.length ? line('evidence-missing', ['warn', 'wait'], w('pre.evNo', { n: evidence.lacks.length }), evidence.lacks.join(', ')) : line('evidence', evidence.lacks ? ['ok', 'ok'] : ['todo', 'todo'], w(evidence.lacks ? 'pre.evAll' : 'pre.ev', { n: evidence.asked }), evidence.lacks ? null : w('pre.evWhy')));
}

// Skills and notes of the draft that may not be used today: each with its step and one press that mends it, or the way to it
export function contextProblems(ctx, pins) {
  const { p, route } = ctx, seen = new Set(), rows = pins.filter((x) => { const k = `${x.ref.kind}:${x.ref.id}@${x.ref.version}`; return !seen.has(k) && seen.add(k); });
  return h('ul', { class: 'xt-pins', id: 'xt-pins' }, rows.map((x) => { const steps = pins.filter((y) => y.ref.id === x.ref.id && y.ref.kind === x.ref.kind).map((y) => y.stepName); return h('li', { 'data-pin': x.ref.id },
    h('p', null, stateMark(x.state), ' ', x.name ? h('a', { href: url.item(route.company, p.id, x.ref, { from: x.step }) }, `${x.name} v${x.ref.version}`) : null, h('span', { class: 'sub muted' }, steps.join(', '))),
    mendEl(ctx, x)); }));
}
export function mendEl(ctx, x, id = `mend-pin-${x.ref.id}`) {
  const { p, route } = ctx;
  if (x.mend === 'approve') return h('div', { class: 'actions' }, btn(w('bd.approveNow', { name: x.name }), { kind: 'sm primary', icon: 'check', id, onClick: () => act('brApprove', { project: p.id, kind: x.ref.kind, id: x.ref.id }) }), h('a', { class: 'btn sm', href: url.item(route.company, p.id, x.ref, { from: x.step }) }, w('br.preview')));
  return h('div', { class: 'actions' }, h('a', { class: 'btn sm', id, href: url.wf(route.company, p.id, { step: x.step, edit: true }) }, icon('draft', 's16'), w(`bd.mend.${x.mend}`)));
}
