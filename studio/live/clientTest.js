// Run with your AI: a session of the draft for a person's own AI, over MCP. The server keeps it (server/studio/sessions.ts). Its key is in the answer to the press that made it and in this module until the page is
// loaded again; it is never put in the address, in storage or in a message.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { toast, confirmDialog } from '../ui/overlays.js';
import { url, go } from '../router.js';
import { ago, dayTime, dur } from '../ui/format.js';
import { open, redraw, canEditTest } from '../testing/parts.js';
import { factWords, say, sentWords, testWords } from './english.js';
import { api } from './api.js';
import '../words.engineering.js';
import '../words.once.js';
import { w } from '../words.js';
import { inputWords } from '../workflow/stand.js';
import { proofSum, stepMark } from './proofRows.js';
import { ranBy } from './checkedBy.js';
import { size } from '../ui/format.js';

export const NAME = 'dotline-test';
/** what a person pastes in a terminal. The old one of the same name goes first: Claude Code does not write over it */
export const lineFor = (client, { url: at, script }, key) => (client === 'codex' ? `codex mcp add ${NAME} --env DOTLINE_URL=${at} --env DOTLINE_MCP_KEY=${key} -- node "${script}"` : `claude mcp remove --scope user ${NAME} >/dev/null 2>&1; claude mcp add --scope user ${NAME} -e DOTLINE_URL=${at} -e DOTLINE_MCP_KEY=${key} -- node "${script}"`);
export const askFor = (name, id, input, files = []) => `Use only the tools of the MCP server ${NAME}. Call apps_list, then job_start for the app "${id}" (${name}) with these inputs: ${JSON.stringify(input)}. ${files.length ? `Ask me for ${files.map((f) => `the file of “${f.name}”`).join(' and ')}, and hand in its name, kind, size and sha256, never its path. ` : ''}Do each step that is due with step_next and step_submit. When it waits for a person, stop and tell me. I decide in dotline. When I say go on, call job_status and continue, and at the end job_result.`;
const CLIENTS = [['claude', 'Claude Code'], ['codex', 'Codex']], off = (client) => (client === 'codex' ? `codex mcp remove ${NAME}` : `claude mcp remove --scope user ${NAME}`);

const at = (p, more = '') => `/api/studio/projects/${encodeURIComponent(p)}/sessions${more}`, some = (n, one) => `${n.toLocaleString('en')} ${n === 1 ? one : `${one}s`}`;
const lists = {}, seen = {}, words = {}, made = {}; // made: session → the answer with its key, while this page stays open
let client = 'claude', timer = null, reading = false, pressing = false, minute = null;
const left = (s) => Math.max(0, Math.ceil((Date.parse(s.until) - Date.now()) / 60_000));
async function read(p, id) {
  if (reading) return; reading = true; clearTimeout(timer); const was = JSON.stringify([lists[p], seen[id], minute]);
  try { const [list, one] = await Promise.all([api('GET', at(p), undefined, p), id ? api('GET', at(p, `/${id}`), undefined, p) : null]); lists[p] = list; if (id) seen[id] = one; minute = one ? left(one) : null; }
  catch (e) { if (id && e.status === 404) seen[id] = null; lists[p] = { plan: null, sessions: [], ...lists[p], error: e.message }; } finally { reading = false; }
  if (was !== JSON.stringify([lists[p], seen[id], minute])) redraw(); else watch(p, id); // what is being copied or typed is not drawn over for nothing
}
let first = null;
function watch(p, id) {
  clearTimeout(timer); const key = `${p}/${id ?? ''}`; if (first !== key) { first = key; read(p, id); return; }
  timer = setTimeout(() => { if (location.hash.includes('/testing/external')) { if (document.hidden) watch(p, id); else read(p, id); } else first = null; }, !id || seen[id]?.state === 'open' ? 1500 : 8000);
}
async function press(p, id, body, then) {
  if (pressing) return; pressing = true; redraw();
  try { const r = await api('POST', at(p, id ? `/${id}` : ''), body ?? {}, p); then?.(r); } catch (e) { toast(say(e.message)); } finally { pressing = false; }
  await read(p, id); redraw(); window.dispatchEvent(new Event('studio:load'));
}
const STATE = { open: ['accent', 'pulse', 'Open'], ended: ['', 'stop', 'Ended'], expired: ['', 'clock', 'Ran out'] };
const mark = (s) => { const [tone, ic, text] = s.waits && s.state === 'open' ? ['wait', 'person', 'Waits for you'] : STATE[s.state]; return h('span', { class: `chip ${tone}`, 'data-state': s.state }, icon(ic), text); };
function line(id, text, label) { return h('div', { class: 'xs-line' }, h('pre', { class: 'live-io', id, tabindex: '0', 'aria-label': label }, text), btn('Copy', { kind: 'sm', id: `${id}-copy`, 'aria-label': `Copy: ${label}`, onClick: async () => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copying did not work. Select the line and copy it.'); } } })); }

export function liveSession(ctx, id) {
  const { p } = ctx, list = lists[p.id], s = id ? seen[id] : null; watch(p.id, id);
  const body = !list || (id && s === undefined) ? h('p', { class: 'muted', role: 'status' }, 'Reading…') : id ? (s ? one(ctx, s) : h('p', null, 'This project has no such test session.')) : start(ctx, list);
  return h('section', { class: 'tst-one tst-wide', 'aria-labelledby': 'xs-t', ...(s ? { 'data-session': s.id, 'data-state': s.state } : {}) },
    h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'xs-t', tabindex: '-1' }, id ? `${w('te.yourAi')} · ${id}` : w('te.yourAi')), s ? mark(s) : null), h('p', { class: 'small muted', id: 'xs-now', role: 'status' }, s ? [s.state === 'open' ? `${some(left(s), 'minute')} left` : `Over since ${dayTime(s.endedAt)}`, s.clients.join(', ') || 'No client has connected', some(s.jobs, 'job'), w('te.rev', { x: String(s.revision).slice(0, 8) })].join(' · ') : 'Your own AI does this draft step by step, on this computer. It stays a draft.')),
    h('div', { class: 'tst-scroll', 'data-scroll': `session/${id ?? p.id}` }, h('div', { class: 'xs-body' }, body)));
}
const filesOf = (p) => p.live.files ?? [];
function start(ctx, { plan, sessions, error }) {
  const { d, p, route } = ctx, may = canEditTest(d, p), to = (x) => url.xt(route.company, p.id, x), running = sessions.find((x) => x.state === 'open');
  return [error ? h('p', { class: 'err', role: 'alert' }, error) : null,
    plan?.ok ? h('dl', { class: 'cs-kv', id: 'xs-plan' }, h('dt', null, w('te.yaRuns')), h('dd', { id: 'xs-snap' }, w('te.rev', { x: String(plan.revision ?? p.live.print).slice(0, 8) }), p.live.versions?.now ? ` · ${w('vr.same', { v: `V${p.live.versions.now}` })}` : ''), h('dt', null, 'Your AI does'), h('dd', null, plan.client.join(', ') || 'No step: this draft asks no AI'), filesOf(p).length ? [h('dt', null, w('ar.you')), h('dd', { id: 'xs-inputs' }, filesOf(p).map(inputWords).join('; '), h('p', { class: 'small muted' }, w('ar.inputHow')))] : null, h('dt', null, 'You decide'), h('dd', null, plan.person.join(', ')), h('dt', null, 'It lasts'), h('dd', null, `${plan.hours} hours, or until you end it`), h('dt', null, 'The key opens'), h('dd', null, 'This draft only. It cannot approve, release or read another project.')) : null,
    plan && !plan.ok ? h('div', { class: 'xt-no', id: 'xt-no', role: 'status' }, h('p', null, say(plan.why)), plan.lacks.length ? h('ul', null, plan.lacks.slice(0, 8).map((l) => h('li', null, say(l.words)))) : null) : null,
    h('div', { class: 'actions' }, btn('Start a test session', { kind: 'primary', id: 'xt-create', disabled: !may || pressing || !plan?.ok, 'aria-describedby': plan?.ok ? null : 'xt-no', onClick: () => press(p.id, null, { revision: plan.revision ?? p.live.print }, (r) => { made[r.id] = r; go(to(r.id)); }) }), running ? h('a', { class: 'btn', href: to(running.id) }, 'Open the session') : null),
    sessions.length ? h('section', null, h('h3', null, 'Earlier sessions'), h('ul', { class: 'xs-list' }, sessions.map((s) => h('li', null, h('a', { href: to(s.id) }, s.id), mark(s), h('span', { class: 'small muted' }, `${ago(s.at)} · ${s.clients.join(', ') || 'no client'} · ${some(s.jobs, 'job')}`))))) : null];
}
function one(ctx, s) {
  const { d, p } = ctx, may = canEditTest(d, p) && s.state === 'open', key = made[s.id], files = filesOf(p), input = Object.fromEntries(Object.entries(s.tries[0]?.input ?? {}).filter(([k]) => !files.some((f) => f.id === k))), name = CLIENTS.find(([c]) => c === client)[1];
  return [s.old ? h('p', { class: 'small ink2' }, 'The draft has changed since. This session still tests the copy it began with.') : null,
    s.state !== 'open' ? h('p', { id: 'xs-over' }, 'The key is dead. What was done is kept below.') : key ? h('section', { id: 'xs-connect' }, h('h3', null, 'Connect your AI'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Client' }, CLIENTS.map(([c, label]) => h('button', { type: 'button', id: `xs-${c}`, 'aria-pressed': c === client ? 'true' : 'false', onClick: () => { client = c; redraw(); } }, label))),
      h('ol', { class: 'xs-steps' }, h('li', null, h('p', null, 'Paste this in a terminal. The key in it is shown this once.'), line('xs-line', lineFor(client, s, key.key), `the line for ${name}`)), h('li', null, h('p', null, `Start ${name} anew, and tell it:`), line('xs-ask', askFor(p.name, p.id, input, files), 'the words for your AI')), h('li', null, h('p', null, 'When it says it waits, decide here.'))), h('p', { class: 'small ink2' }, 'When you are done, take it out of your client: ', h('code', null, off(client)))) : h('p', { id: 'xs-hidden', class: 'ink2' }, 'The key was shown once and is not shown again. If you did not paste it, end this session and start another.'),
    s.work.length ? s.work.map((j) => jobEl(ctx, s, j, may)) : h('p', { class: 'muted', id: 'xs-none' }, s.state === 'open' ? 'Nothing was done yet. This page shows it as it comes.' : 'Nothing was done in this session.'),
    s.calls.length ? h('details', { id: 'xs-calls' }, h('summary', null, `Calls of the client (${s.calls.length}${s.calls.length === 100 ? ', the last ones' : ''})`), h('ol', { class: 'xs-list' }, s.calls.map((c) => h('li', null, h('code', null, c.tool), h('span', { class: 'small muted' }, `${dayTime(c.at)} · ${c.result === 'ok' ? 'answered' : `refused: ${c.rule ?? c.result}`}`))))) : null,
    may ? h('div', { class: 'actions' }, btn('End session', { icon: 'stop', id: 'xs-end', disabled: pressing, onClick: () => confirmDialog({ title: 'End this test session?', body: 'Its key stops working at once. What was done is kept.', confirm: 'End session', onConfirm: () => press(p.id, s.id, { what: 'end' }, () => { delete made[s.id]; }) }) })) : null];
}
const JOB = { waiting: 'Waits for a person', approved: 'Approved', queued: 'Under way', running: 'Under way', failed: 'Stopped', needs_info: 'Waits for more information' }, BY = { client: 'Your AI', person: 'A person', code: 'dotline' };
function jobEl(ctx, s, j, may) {
  return h('section', { class: 'xs-job', 'data-job': j.id, 'data-state': j.state }, h('h3', null, `Job ${j.id}`), h('p', { class: 'small muted' }, [JOB[j.state] ?? j.state, j.due && s.state === 'open' && j.dueFrom ? `at “${s.steps.find((x) => x.id === j.due)?.name ?? j.due}”` : null, dayTime(j.at)].filter(Boolean).join(' · ')), j.error ? h('p', { class: 'err' }, testWords(j.error)) : null,
    j.handed?.length ? h('dl', { class: 'cs-kv', 'data-handed': '' }, h('dt', null, w('ar.given')), h('dd', null, j.handed.map((x) => h('p', { title: `sha256 ${x.file.sha256}` }, `${x.name}: ${x.file.name} · ${size(x.file.bytes)} · sha256 ${x.file.sha256.slice(0, 12)}…`)), h('p', { class: 'small muted' }, w('ar.givenHow')))) : null,
    proofEl(j), j.waits && may ? waitBox(ctx, s, j) : null,
    h('ol', { class: 'tr' }, j.steps.map((x, i) => { const key = `${j.id}/${i}`, on = open.get(key) ?? false, [sign, tone] = stepMark(x, x.round === j.steps.at(-1).round ? j.proof : []); return h('li', { class: `tr-s in ${on ? 'open' : ''}`, 'data-step': x.step, 'data-by': x.by }, h('div', { class: 'tr-r' }, h('button', { type: 'button', class: 'tr-b', id: `xs-${j.id}-${i}`, 'aria-expanded': on ? 'true' : 'false', onClick: () => { open.set(key, !on); redraw(); } }, h('span', { class: `st ${tone}` }, icon(sign, 's16')), h('span', { class: 'tr-n' }, h('b', null, x.name), h('span', { class: 'tr-l' }, `${(x.kind === 'check' && ranBy(x.output, x.by === 'client' ? 'live' : null)) || (x.client ?? BY[x.by])}${x.round > 1 ? ` · round ${x.round}` : ''}`)), h('span', { class: 'tr-m' }, x.ms ? dur(x.ms) : ''))),
      on ? h('div', { class: 'tr-d' }, h('dl', null, h('dt', null, 'Went in'), h('dd', null, h('pre', { class: 'live-io' }, sentWords(x.input) || '—')), h('dt', null, 'Came out'), h('dd', null, h('pre', { class: 'live-io' }, testWords(x.output || x.said) || '—')))) : null); })),
    j.decisions.length ? h('ul', { class: 'xs-list' }, j.decisions.map((x) => h('li', null, `${x.decision === 'return' ? 'Sent back' : 'Approved'} by ${x.by}${x.reason ? `: ${x.reason}` : ''}`))) : null, j.result ? h('div', null, h('h4', null, 'Result'), h('pre', { class: 'live-io' }, j.result)) : null);
}
function waitBox({ p }, s, j) {
  const x = j.waits, key = `${j.id}/${x.hash}`, send = (what) => { const said = words[key] ?? ''; if (what === 'back' && !said.trim()) { toast('Say what is wrong when you send it back.'); document.getElementById(`xs-words-${j.id}`)?.focus(); return; } press(p.id, s.id, { what, job: j.id, hash: x.hash, words: said }, () => { delete words[key]; }); };
  return h('section', { class: 'xs-wait' }, h('h4', null, 'It waits for you'), x.does ? h('p', { class: 'small ink2' }, x.does) : null, h('pre', { class: 'live-io', tabindex: '0', 'aria-label': 'The answer so far' }, x.draft || 'There is no answer yet.'), x.facts.length ? h('dl', { class: 'cs-kv' }, x.facts.map(factWords).map((f) => [h('dt', null, f.name), h('dd', null, typeof f.value === 'string' ? f.value : JSON.stringify(f.value))])) : null,
    x.mayReturn ? h('div', { class: 'field' }, h('label', { for: `xs-words-${j.id}` }, 'What is wrong, if you send it back'), h('textarea', { class: 'input', id: `xs-words-${j.id}`, rows: 2, onInput: (e) => { words[key] = e.target.value; } }, words[key] ?? '')) : null,
    h('div', { class: 'actions' }, btn('Approve', { kind: 'primary', id: `xs-approve-${j.id}`, disabled: pressing, onClick: () => send('approve') }), x.mayReturn ? btn('Send back', { id: `xs-back-${j.id}`, disabled: pressing, onClick: () => send('back') }) : null));
}
/** what the AI said beside what was checked, a rule a line. The two never stand in one column */
function proofEl(j) {
  if (!j.proof?.length) return null; const { rows, ok, words: sum } = proofSum(j.proof);
  return h('section', { class: 'pf', 'data-proof': ok ? 'whole' : 'open', 'aria-labelledby': `pf-${j.id}` }, h('h4', { id: `pf-${j.id}` }, w('pf.h'), h('span', { class: 'small muted' }, sum)),
    rows.length ? h('table', { class: 'table' }, h('thead', null, h('tr', null, ['rule', 'said', 'checked'].map((k) => h('th', { scope: 'col' }, w(`pf.${k}`))))), h('tbody', null, rows.map((r) => h('tr', { 'data-verdict': r.verdict }, h('td', null, r.rule, r.step ? h('span', { class: 'small muted pf-at' }, r.step) : null), h('td', { class: 'ink2' }, r.said ? `“${r.said}”` : h('span', { class: 'muted' }, w('pf.nothing'))), h('td', null, h('span', { class: `st ${r.tone}` }, icon(r.icon, 's16'), r.word), r.why ? h('span', { class: 'small ink2 pf-at' }, r.why) : null))))) : null);
}
