// The agent of the position, drawn from the server's record (standing.js): on Overview, in the setup of a thread, on a new project, and above Send.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/overlays.js';
import { toAdmin } from './session.js';

const standOf = (d) => d.agents?.architect?.stand ?? null;
/** the way to the page where a set is put in use: a press for the operator, words for everybody else */
export const adminWay = (d, id) => (d.operator ? h('button', { type: 'button', class: 'link-btn small', id, onClick: () => toAdmin().catch((e) => toast(e.message)) }, 'Open Platform Admin') : h('span', { class: 'small muted' }, 'The owner of the app does that in Platform Admin.'));
const mark = (x, calm) => h('span', { class: `st ${x.ok ? 'ok' : calm ? 'todo' : 'wait'}`, title: x.why }, icon(x.ok ? 'ok' : calm ? 'todo' : 'warn', 's16'), x.word); // calm: not connected yet is no fault
/** beside the agent on Overview: the set it is of, or that there is none and where to put one in use */
export function agentNote(d) { const x = standOf(d); return !x ? null : x.ok ? h('span', { class: 'muted', title: x.why }, ` · ${x.short}`) : [' ', mark(x, true), ' ', adminWay(d, 'ov-admin')]; }
/** the version in the setup of a thread */
export function liveVersion(d, t, lib, v, on) {
  return h('label', { class: `ver ${on ? 'on' : ''}` }, h('input', { type: 'radio', name: `ver-${t.id}`, value: v.v, checked: on }),
    h('span', { class: 'v-main' }, h('b', null, `${lib.name} ${v.v}`), ' ', mark(v.stand)),
    h('span', { class: 'v-sub small muted' }, v.stand.why, ' ', v.stand.ok ? null : adminWay(d, 'setup-admin')));
}
/** above Send: who would answer, when it is not the agent of an Active Set */
export function answersNote(d) { const x = standOf(d); return !x || x.ok ? null : h('p', { class: 'ctx-say tiny muted', 'data-agent': x.state }, x.state === 'none' ? `No Active Set: ${x.name} ${x.v} would answer.` : x.why); }
