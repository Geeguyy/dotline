// Where a fault came from, in Run info: each question of a run with the rows that lacked before it, what was left out of its answer and why, and what still lacks after it. The server worked it out (server/studio/report.ts);
// it is read when the person looks at the run, and only a run that ended is kept here.
import { h } from '../ui/dom.js';
import { api } from './api.js';

const open = new Set(), folded = (key, cls, head, ...inner) => h('details', { class: cls, open: open.has(key), onToggle: (e) => { open[e.currentTarget.open ? 'add' : 'delete'](key); } }, h('summary', null, head), ...inner); // what is open stays open when the page is drawn again
const had = new Map(), NAME = { draft: 'The proposal', repair: 'Sent back to mend it', change: 'The change', fill: 'To fill in what lacked', helper: 'A helper of the team' };
const WHO = { app: 'The app', harness: 'The harness', agent: 'The agent', connection: 'The connection' };
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const ids = (title, xs) => (xs?.length ? h('div', null, h('h5', null, `${title} (${xs.length})`), h('p', { class: 'wh-ids' }, xs.map((x) => h('code', null, x)))) : null);
const lines = (title, xs) => (xs.length ? h('div', null, h('h5', null, `${title} (${xs.length})`), h('ul', null, xs.map(([who, what, why]) => h('li', null, h('b', null, what), h('span', null, `${who ? ` ${who}: ` : ' '}${why}`))))) : null);
const whole = (key, title, text) => (text ? folded(`${key} ${title}`, 'wh-raw', title, h('pre', { class: 'code', tabindex: '0' }, text)) : null);
const laid = (text) => { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } };

function question(x, i, run) {
  const s = run.steps.find((y) => y.seq === x.call), key = `${run.id} ${x.seq}`, after = x.after === null ? 'not known' : x.after.length;
  return folded(key, 'wh-q', [h('b', null, `${i + 1}. ${NAME[x.question]}${['fill', 'repair'].includes(x.question) ? `, round ${x.round}` : ''}`), h('span', { class: 'muted' }, ` ${x.failed ? 'It failed.' : `${x.before === null ? 'Not known' : x.before.length} lacked before, ${after} after.`}${x.refused.length ? ` ${many(x.refused.length, 'thing')} left out.` : ''}`)],
    x.unseen ? h('p', { class: 'small' }, x.unseen) : null, x.failed ? h('p', { class: 'small' }, h('b', null, `${WHO[x.failed.from]}. `), x.failed.why) : null,
    ids('Lacked before it', x.before), ids('Asked for', x.asked),
    lines('Left out of the answer', x.refused.map((y) => [WHO[y.by], y.what, y.why])), lines('Found wrong in what was taken', x.found.map((y) => [null, y.row ?? '', y.why])),
    lines('Still lacks after it', x.stays.map((y) => [WHO[y.from], y.row, y.why])), ids('Waits for a person', x.person),
    s ? [whole(key, 'What was sent', s.input), whole(key, 'The raw answer', s.output ? laid(s.output) : null)] : null);
}
function body(run) {
  if (!run.reports?.length) return h('p', { class: 'small muted' }, 'This run was made before the app kept this.');
  const n = (from) => run.reports.at(-1).stays.filter((y) => y.from === from).length, last = run.reports.at(-1), whose = ['agent', 'harness', 'app'].filter(n).map((k) => `${n(k)} because of ${WHO[k].toLowerCase()}`), left = run.ended?.left.length ?? 0, other = left - last.stays.length - last.person.length;
  const parts = [...whose, last.person.length ? `${last.person.length} for a person to settle` : null, other > 0 ? `${other} not connected yet` : null].filter(Boolean);
  return [run.ended ? h('p', { class: 'small' }, h('b', null, 'Why it ended: '), run.ended.why, left ? ` ${many(left, 'row')} still ${left === 1 ? 'lacks' : 'lack'}${parts.length ? `: ${parts.join(', ')}` : ''}.` : '') : h('p', { class: 'small' }, 'It is still going.'), run.reports.map((x, i) => question(x, i, run))];
}
/** r: a run of the live app */
export function whenceEl(r) {
  const box = h('div', { class: 'whence', id: 'run-whence' }), put = (...xs) => box.replaceChildren(...[...xs].flat(Infinity).filter(Boolean)); if (had.has(r.id)) { put(body(had.get(r.id))); return box; }
  put(h('p', { class: 'small muted', role: 'status' }, 'Reading…'));
  api('GET', `/api/architect/runs/${encodeURIComponent(r.id)}`, undefined, r.project).then((x) => { if (x.ended) had.set(r.id, x); put(body(x)); }, (e) => put(h('p', { class: 'small', role: 'alert' }, e.message)));
  return box;
}
