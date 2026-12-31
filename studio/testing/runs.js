// Runs: the list at the left, the trace in the middle, verdict and evidence at the right; and Run test, in the place of the two.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, sample } from '../ui/parts.js';
import { ui, setUi } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { graphOf, person } from '../model.js';
import { ago, dayTime, size } from '../ui/format.js';
import { parseRef, itemOf } from '../resources.js';
import { clients } from './fixtures.js';
import { revisionOf, fileSetsOf, casesOf } from './pins.js';
import { can } from './session.js';
import { rowsOf, roundsOf, runById, sidesOf } from './results.js';
import { traceOf } from './trace.js';
import { countOf } from './evaluate.js';
import { sampleLacks, filesFor } from './actions.js';
import { clockOf } from './sets.js';
import { modeOf } from '../mode.js';
import { failureOf, expectedWord, actualWord } from './failure.js';
import { failureBox } from './failureBox.js';
import { problemsOf } from '../skills/bind.js';
import { contextProblems } from './preflight.js';
import { usageOf, sinceOf, handedOver } from '../runs/manifest.js';
import { sourceOfRun } from '../brain/proposals.js';
import { openForm, proposeForm, keptFrom, isOpen } from '../brain/propose.js';
import { executorWords } from '../workflow/contractView.js';
import { act, open, redraw, canEditTest, runState, executionText, verdictMark, checkMark, checkWhy, evidenceRows, evMark, fold, stepLabel, cutLine, sub, select, firstName, what } from './parts.js';

const filter = {}; // by project: { q, result, mode, version }
const reason = {}; // the words of a review not yet sent
export const modeWord = (r) => w(r.mode === 'simulated' ? 'rn.mode.sample' : 'rn.mode.manual');
export const doerWord = (r) => (r.mode === 'simulated' ? w('rn.byPreview') : w('rn.byClient', { client: clients[r.client].name }));

export function runsTab(ctx, area, id, step) {
  const { d, p } = ctx;
  const rows = rowsOf(d, p.id), rounds = roundsOf(d, p).reverse();
  const making = area === 'new';
  const run = making ? null : id ? rows.find((r) => r.id === id) : rows[0];
  const round = making || run ? null : rounds.find((r) => r.id === id) ?? (id ? null : rounds[0]);
  if (id && !making && !run && !round) return null;
  if (!rows.length && !rounds.length && !making) return h('div', { class: 'tst-one' }, h('div', { class: 'xt-none' }, h('h2', null, w('rn.none')), h('p', { class: 'ink2' }, casesOf(d, p).length ? w('rn.noneWhy') : w('rn.noneNoCases'))));
  return h('div', { class: 'tst-runs' }, listCol(ctx, rows, rounds, run?.id ?? round?.id),
    making ? newRun(ctx, id, step) : run ? [traceCol(ctx, run, step), verdictCol(ctx, run)] : roundCol(ctx, round));
}

// ---------- the list ----------
function listCol(ctx, rows, rounds, on) {
  const { d, p, route } = ctx;
  const f = (filter[p.id] ??= { q: '', result: 'all', mode: 'all', version: 'all' });
  const today = revisionOf(graphOf(d, p));
  const versions = [...new Set(rows.map((r) => r.revision))];
  const set = (k) => (v) => { f[k] = v; redraw(); };
  const fits = (r) => (f.result === 'all' || r.verdict.result === f.result) && (f.mode === 'all' || r.mode === f.mode) && (f.version === 'all' || r.revision === f.version) && `${r.id} ${r.case.id} ${r.case.name} ${r.revision}`.toLowerCase().includes(f.q.trim().toLowerCase());
  const shown = rows.filter(fits);
  const showRounds = ['all', 'pass', 'fail'].includes(f.result) && f.mode === 'all' && f.version === 'all' && !f.q ? rounds : [];
  return h('section', { class: 'tst-list', 'aria-label': w('ts.runs') },
    h('div', { class: 'tst-filter' },
      h('input', { class: 'input sm', id: 'rn-q', type: 'search', placeholder: w('rn.find'), 'aria-label': w('rn.find'), value: f.q, onInput: (e) => { f.q = e.target.value; redraw(); } }),
      rows.length ? h('div', { class: 'three' },
        select('rn-f-result', w('rn.f.result'), [['all', w('rn.f.result')], ...['pass', 'fail', 'blocked', 'open'].map((x) => [x, w(`xt.v.${x}`)])], f.result, set('result')),
        select('rn-f-mode', w('rn.f.mode'), [['all', w('rn.f.mode')], ['simulated', w('rn.mode.sample')], ['manual-mcp', w('rn.mode.manual')]], f.mode, set('mode')),
        select('rn-f-version', w('rn.f.version'), [['all', w('rn.f.version')], ...versions.map((v) => [v, `${v}${v === today ? ` · ${w('rn.today')}` : ''}`])], f.version, set('version'))) : null),
    h('div', { class: 'tst-scroll', 'data-scroll': `list/${p.id}` },
      shown.map((r) => h('a', { class: 'rn', id: `rn-${r.id}`, 'data-run': r.id, 'data-result': r.verdict.result, href: sub(route, p, `run/${r.id}`), 'aria-current': r.id === on ? 'true' : null },
        h('span', { class: 'rn-t' }, h('b', null, `${r.case.id} ${r.case.name}`), verdictMark(r.verdict.result)),
        h('span', { class: 'rn-m' }, h('span', { class: 'id' }, r.id), ' · ', executionText(r.state, r.verdict), ` · ${modeWord(r)}`),
        h('span', { class: 'rn-m' }, r.mode === 'simulated' ? '' : `${doerWord(r)} · `, h('span', null, w('xt.rev', { rev: r.revision })), ` · ${ago(r.at)}`))),
      !shown.length && !showRounds.length ? h('p', { class: 'muted small pad' }, w('rn.noMatch')) : null,
      showRounds.length ? [h('h3', { class: 'rn-h' }, w('rn.rounds')), showRounds.map((r) => { const n = r.cases.filter((c) => c.result === 'pass').length; return h('a', { class: 'rn', 'data-round': r.id, href: sub(route, p, `run/${r.id}`), 'aria-current': r.id === on ? 'true' : null },
        h('span', { class: 'rn-t' }, h('b', null, w('rn.round', { n: r.n, v: r.version })), verdictMark(n === r.cases.length ? 'pass' : 'fail')), h('span', { class: 'rn-m' }, w('rn.roundOf', { n, total: r.cases.length }), ` · ${ago(r.at)}`)); })] : null));
}

// ---------- one run: the trace ----------
const TR = { done: ['ok', 'ok'], running: ['pulse', 'accent'], retry: ['pulse', 'accent'], failed: ['fail', 'block'], skipped: ['minus', 'todo'], notrun: ['todo', 'todo'], waits: ['person', 'wait'], refused: ['fail', 'block'], part: ['warn', 'wait'] };
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB') : '');
function traceCol(ctx, r, step) {
  const { d, p, route } = ctx;
  const { run, view: v } = r;
  const steps = traceOf(run, v), today = graphOf(d, p);
  const at = step ?? v.verdict.step ?? null;
  const stale = r.revision !== revisionOf(today);
  return h('section', { class: 'tst-trace', 'aria-labelledby': 'rn-title', 'data-run-open': r.id, 'data-state': r.state },
    h('div', { class: 'tst-h' },
      h('div', { class: 'tst-ht' }, h('h2', { id: 'rn-title', tabindex: '-1' }, h('span', { id: 'rn-id' }, r.id), ` ${r.case.name}`), runState(r),
        h('span', { class: 'grow' }), can(run).stop && canEditTest(d, p) ? btn(w('rn.stop'), { kind: 'sm', icon: 'stop', id: 'rn-stop', onClick: () => act('stStop', { project: p.id, id: r.id }) }) : null,
        r.mode === 'manual-mcp' ? h('a', { class: 'btn sm', id: 'xt-to-session', href: url.xt(route.company, p.id, r.id) }, icon('link', 's16'), w('rn.session')) : null),
      h('p', { class: 'small muted', id: 'rn-meta' }, [modeWord(r), doerWord(r), w('xt.rev', { rev: r.revision }) + (stale ? ` (${w('rn.earlier')})` : ` (${w('rn.today')})`), run.pin.setV != null ? w('rn.set', { v: run.pin.setV }) : w('rn.setNone'), dayTime(r.at), r.mode === 'manual-mcp' ? w('rn.attempt', { n: v.attempt }) : null].filter(Boolean).join(' · ')),
      run.pin.standIn?.length ? h('p', { class: 'small tst-stand' }, icon('eye', 's16'), w('rn.stood', { tool: run.pin.standIn.map((t) => d.tools[t]?.name ?? t).join(', ') })) : null),
    h('div', { class: 'tst-scroll', 'data-scroll': `trace/${r.id}` }, h('ol', { class: 'tr' }, steps.map((x, i) => stepRow(ctx, r, x, i, steps, at, today)))));
}

function stepRow(ctx, r, x, i, all, at, today) {
  const { d, p, route } = ctx;
  const key = `${r.id}/tr/${x.step}`;
  const blamed = r.verdict.why === 'check' && r.verdict.step === x.step;
  const [ic, tone] = blamed ? ['warn', 'wait'] : TR[x.state] ?? ['todo', 'todo'];
  const here = today.nodes.some((n) => n.id === x.step);
  const isOpen = open.get(key) ?? (x.step === at);
  const loopStart = x.loop && all[i - 1]?.loop !== x.loop;
  const res = x.result;
  const line = x.state === null ? w(r.view.playing ? 'tr.notYet' : 'tr.nothing') : x.state === 'waits' ? w('tr.waits', { who: person(d, r.run.pin.graph.nodes.find((n) => n.id === x.step)?.who ?? '').name }) : x.why ?? (x.type === 'human' && r.run.review ? w(`tr.review.${r.run.review.decision}`, { who: firstName(d, r.run.review.by) }) : x.path ? w('tr.path', { path: x.path }) : x.rounds ? roundsLine(x) : res ? [`${res.count} ${res.unit}`, ...(res.rows ?? []).slice(0, 2).map(([a, b]) => `${a} ${b}`)].join(' · ') : x.of ? w('tr.handed', { n: x.got, total: x.of }) : w(`tr.st.${x.state}`));
  return [loopStart ? h('li', { class: 'tr-loop' }, icon('loop', 's16'), r.run.pin.graph.groups.find((g) => g.id === x.loop)?.label) : null,
    h('li', { class: `tr-s ${x.loop ? 'in' : ''} ${isOpen ? 'open' : ''}`, 'data-step': x.step, 'data-tr': x.state ?? 'none' },
      h('div', { class: 'tr-r' },
        h('button', { type: 'button', class: 'tr-b', id: `tr-${x.step}`, 'aria-expanded': isOpen ? 'true' : 'false', onClick: () => { open.set(key, !isOpen); redraw(); } },
          h('span', { class: `st ${tone}`, title: w(blamed ? 'tr.st.blamed' : `tr.st.${x.state ?? 'none'}`), role: 'img', 'aria-label': w(blamed ? 'tr.st.blamed' : `tr.st.${x.state ?? 'none'}`) }, icon(ic, 's16')),
          h('span', { class: 'tr-n' }, h('b', null, stepLabel(r.run.pin.graph, x.step, x.name)), h('span', { class: 'tr-l' }, line), blamed ? h('span', { class: 'tr-l blame' }, w('tr.blamed', { check: r.verdict.check.name })) : null),
          h('span', { class: 'tr-m' }, x.tries > 1 ? w(r.mode === 'simulated' ? 'tr.tries' : 'rn.attempt', { n: x.tries }) : '', h('time', null, time(x.time)))),
        here ? h('a', { class: 'icon-btn', id: `tr-open-${x.step}`, href: url.wf(route.company, p.id, { step: x.step, from: r.id }), 'aria-label': w('tr.openStep', { step: x.name }), title: w('tr.openStep', { step: x.name }) }, icon('workflow', 's16')) : h('span', { class: 'icon-btn off', title: w('tr.gone') }, icon('hide', 's16'))),
      isOpen ? stepDetail(ctx, r, x, here) : null)];
}
const roundsLine = (x) => { const n = (s) => x.rounds.filter((q) => q.state === s).length; const paths = x.rounds.reduce((o, q) => (q.path ? { ...o, [q.path]: (o[q.path] ?? 0) + 1 } : o), {}); return [w(n('done') === 1 ? 'tr.round1' : 'tr.rounds', { n: n('done') }), ...Object.entries(paths).map(([k, v]) => `${v} ${k}`), n('failed') ? w('tr.roundsFailed', { n: n('failed') }) : null].filter(Boolean).join(' · '); };
export function refChips(ctx, r, x, here) {
  const { d, p, route } = ctx;
  return x.refs.map((t) => { const ref = parseRef(t), name = itemOf(d, ref.kind, ref.id)?.name ?? ref.id; const text = [icon({ tool: 'tool', skill: 'book', brain: 'brain' }[ref.kind], 's16'), `${name} ${ref.version != null ? `v${ref.version}` : w('tr.proposed')}`];
    return here ? h('a', { class: 'res-ref', 'data-ref': t, href: url.wf(route.company, p.id, { step: x.step, res: { kind: ref.kind, id: ref.id, version: ref.version, run: r.id } }) }, text) : h('span', { class: 'res-ref', 'data-ref': t }, text); });
}
function stepDetail(ctx, r, x, here) {
  const { d } = ctx;
  const pinned = r.run.pin.graph.nodes.find((n) => n.id === x.step), ex = r.run.pin.executors?.[x.step];
  const doer = r.run.pin.steps && ex && r.mode !== 'simulated' ? `${executorWords(d, pinned, ex)}${ex === 'external' ? ` (${w('tr.by.client', { client: clients[r.client].name })})` : ''}` : r.mode === 'simulated' ? (x.executor === 'person' ? w('tr.by.person') : x.standIn ? w('tr.by.standIn') : w('tr.by.sample', { who: w(`res.exShort.${x.executor}`) })) : w(`tr.by.${x.asks[0]?.by ?? 'touchstone'}`, { client: clients[r.client].name });
  const refs = refChips(ctx, r, x, here);
  const kv = (k, v) => (v ? [h('dt', null, k), h('dd', null, v)] : null);
  return h('div', { class: 'tr-d' },
    h('dl', null, kv(w('tr.who'), doer), kv(w('tr.rev'), r.run.pin.steps?.[x.step] ? h('code', null, r.run.pin.steps[x.step]) : null), kv(w('tr.in'), [x.from.join(', '), x.files.join(', ')].filter(Boolean).join(' · ') || x.inputs.join(', ') || null),
      kv(w('tr.out'), x.result && !x.rounds ? [`${x.result.count} ${x.result.unit}`, x.result.rows?.length ? h('ul', { class: 'plain' }, x.result.rows.map(([a, b]) => h('li', null, `${a}: ${b}`))) : null] : x.gives), kv(w('tr.with'), refs.length ? h('span', { class: 'refs' }, refs) : null)),
    x.rounds?.length ? h('table', { class: 'table tight' }, h('thead', null, h('tr', null, ['round', 'cut', 'state', 'note'].map((k) => h('th', null, w(`tr.col.${k}`))))), h('tbody', null, x.rounds.map((q) => h('tr', { 'data-round-n': q.n }, h('td', null, String(q.n)), h('td', null, q.item), h('td', { class: 'nowrap' }, q.path ?? w(`tr.st.${q.state}`), q.tries > 1 ? ` · ${w('tr.tries', { n: q.tries })}` : ''), h('td', null, q.note ?? ''))))) : null,
    contextRows(ctx, r, x),
    x.asks.length ? h('ul', { class: 'tr-ev' }, x.asks.map((e) => h('li', null, evMark(e, r.view.playing).mark, h('span', null, what(e)), e.ref ? h('code', null, e.ref) : null))) : null);
}

// what the step was given to work from: pinned, opened, claimed are said apart; the words are those of the pinned version
function contextRows(ctx, r, x) {
  const { d, p, route } = ctx, man = r.run.pin.context, mine = man?.items?.filter((y) => y.step === x.step) ?? [];
  if (!mine.length) return null;
  const rows = usageOf(man, r.view.context ?? []).filter((y) => y.step === x.step), t = (y) => h('span', { class: 'muted' }, ` ${dayTime(y.at)}, ${w('cx.seen')}`);
  return h('section', { class: 'cx', id: `cx-${x.step}` }, h('h4', null, w('cx.h')), rows.map((y) => { const since = sinceOf(d, p, y, man), text = handedOver(d, p, y); return h('div', { class: 'cx-i', 'data-cx': y.ref },
    h('p', null, h('a', { href: url.item(route.company, p.id, y, { run: r.id }) }, `${y.name} v${y.version}`), y.section ? ` · ${y.section}` : '', h('span', { class: 'muted' }, ` · ${w(y.required ? 'cx.required' : 'cx.optional')}`), since.revoked ? h('span', { class: 'st block', 'data-since': 'revoked' }, icon('block', 's16'), w('cx.revokedSince')) : since.newer ? h('span', { class: 'muted' }, ` · ${w('cx.newer', { v: since.newer })}`) : null),
    h('ul', { class: 'plain' }, h('li', { 'data-use': 'pinned' }, w('cx.pinned'), h('span', { class: 'muted' }, ` ${dayTime(man.at)}`)), y.retrieved ? h('li', { 'data-use': 'retrieved' }, w('cx.retrieved'), t(y.retrieved)) : null,
      r.mode === 'simulated' ? h('li', { class: 'muted', 'data-use': 'sample' }, w('cx.sampleNone')) : y.read ? h('li', { 'data-use': 'read' }, icon('ok', 's16'), w('cx.read'), t(y.read)) : y.refused ? h('li', { class: 'bad', 'data-use': 'refused' }, icon('block', 's16'), w(y.refused.why === 'notPinned' ? 'cx.refused.notPinned' : 'cx.refused.revoked')) : r.view.playing ? null : h('li', { class: y.required ? 'bad' : 'muted', 'data-use': 'never' }, icon('warn', 's16'), w('cx.never')),
      y.claimed ? h('li', { 'data-use': 'claimed' }, w('cx.claimed'), h('span', { class: 'muted' }, ` ${w('cx.notSeen')}`)) : null),
    y.read ? fold(`${r.id}/cx/${x.step}/${y.ref}`, w('cx.words'), h('pre', { class: 'res-text' }, text ?? w('cx.gone'))) : null); }), h('p', { class: 'small muted' }, w('cx.followed')));
}

// ---------- one run: verdict and evidence ----------
function verdictCol(ctx, r) {
  const { d, p, route } = ctx;
  const { run, view: v } = r, vd = v.verdict, graph = run.pin.graph;
  const edit = canEditTest(d, p), ended = vd.result !== 'open';
  const n = countOf(v.checks), exact = v.checks.filter((c) => c.kind === 'exact'), judge = v.checks.filter((c) => c.kind === 'judge'), people = v.checks.filter((c) => c.kind === 'person');
  const lacks = v.evidence.filter((e) => ['missing', 'refused'].includes(e.status));
  const step = vd.step ? graph.nodes.find((x) => x.id === vd.step) : null, here = step && graphOf(d, p).nodes.some((x) => x.id === step.id);
  const why = vd.why === 'check' ? checkWhy(vd.check) : vd.why === 'failed' && v.fail?.why ? w('rn.v.stepFailed', { step: step?.name ?? '', why: v.fail.why }) : vd.why === 'changes' && run.review?.reason ? w('rn.v.changesWhy', { who: firstName(d, run.review.by), reason: run.review.reason }) : w(`rn.v.${vd.why}`, { who: reviewer(d, run)?.first ?? '', what: vd.capability ?? '', step: step?.name ?? '' });
  const f = failureOf(r);
  const other = partner(d, p, r);
  const sayer = (label, body, more) => h('div', { class: 'vc' }, h('dt', null, label, more ? h('span', { class: 'muted' }, more) : null), h('dd', null, body));
  const one = (c) => h('div', { class: 'ck', 'data-check': c.id, 'data-result': c.result }, checkMark(c.result), h('span', null, h('b', null, c.name), h('span', { class: 'muted' }, ` v${c.v}`), h('span', { class: 'ck-w' }, checkWhy(c))));
  const diffs = v.checks.filter((c) => c.diff?.length).sort((a, b) => (a.result === 'fail' ? 0 : 1) - (b.result === 'fail' ? 0 : 1));
  return h('section', { class: 'tst-side', 'aria-label': w('rn.side') }, h('div', { class: 'tst-scroll', 'data-scroll': `side/${r.id}` },
    h('div', { class: 'vd', role: 'status' }, h('div', { class: 'vd-h' }, verdictMark(vd.result, { id: 'xt-verdict', class: 'big' }), h('span', { class: 'muted small' }, w('rn.onSample'))),
      h('p', { id: 'rn-why' }, why),
      f && run.pin.steps ? failureBox(f) : null,
      ended && lacks.length ? h('p', { class: 'small', id: 'rn-missing' }, h('b', null, w('rn.missing')), ` ${lacksLine(d, run, lacks)}`) : null,
      h('div', { class: 'actions' },
        here && vd.result !== 'pass' ? h('a', { class: `btn ${vd.why === 'noClip' && run.mode === 'manual-mcp' ? '' : 'primary'}`, id: 'rn-open-step', href: url.wf(route.company, p.id, { step: step.id, from: r.id }) }, icon('workflow', 's16'), w('rn.openStep', { step: step.name })) : null,
        other ? h('a', { class: 'btn', id: 'rn-compare', href: sub(route, p, `compare/${other.id}/${r.id}/${r.case.id}`) }, icon('columns', 's16'), w('rn.compareWith', { id: other.id })) : null,
        ended && edit ? h('a', { class: 'btn', id: 'rn-again', href: sub(route, p, `new/${r.case.id}/${r.id}`) }, icon('reset', 's16'), w('rn.again')) : null,
        ended && edit && v.out ? h('a', { class: 'btn ghost', id: 'rn-to-case', href: sub(route, p, `cases/new/${r.id}`) }, w('rn.toCase')) : null,
        ended && edit && !isOpen(r.id) ? btn(w('sv.lesson'), { kind: 'ghost', icon: 'brain', id: 'rn-lesson', onClick: () => openForm(r.id, { text: why, type: 'lesson' }) }) : null),
      proposeForm(ctx, r.id, sourceOfRun({ run: r.id, step: vd.step ?? null, check: vd.check?.id ?? null, verdict: vd.result, by: d.me, at: run.at ?? r.at })), keptFrom(ctx, (s) => s.kind === 'run' && s.run === r.id)),
    h('section', { class: 'tst-sec' }, h('h3', null, w('rn.checks'), h('span', { class: 'count', id: 'rn-count' }, v.checks.length ? w(n.na ? 'ck.countNa' : 'ck.count', n) : '')),
      run.pin.evaluators ? h('dl', { class: 'vcs' },
        sayer(w('rn.voice.client'), h('span', { class: 'ink2', id: 'rn-client-says' }, run.mode === 'simulated' ? w('rn.client.none') : w(v.finished ? 'rn.client.done' : v.messages.length ? 'rn.client.part' : 'rn.client.nothing', { client: clients[run.client].name, n: v.received }))),
        exact.length ? sayer(w('rn.voice.exact'), exact.map(one)) : null, judge.length ? sayer(w('rn.voice.judge'), judge.map(one), w('rn.voice.judgeNote')) : null, people.length ? sayer(w('rn.voice.person'), people.map(one)) : null)
        : h('p', { class: 'ink2 small' }, w('rn.noEvaluators')), noReview(d, r, lacks)),
    diffs.length ? h('section', { class: 'tst-sec' }, h('h3', null, w('rn.diff')), h('table', { class: 'table tight', id: 'rn-diff' }, h('thead', null, h('tr', null, ['what', 'expected', 'actual', 'diff'].map((k) => h('th', null, w(`rn.diff.${k}`))))),
      h('tbody', null, diffs.flatMap((c) => c.diff.map((x) => h('tr', { class: x.ok ? '' : 'is-fail', 'data-ok': x.ok ? 'yes' : 'no' }, h('td', null, x.what), h('td', null, expectedWord(c, x)), h('td', null, actualWord(c, x)), h('td', { class: 'nowrap' }, x.ok ? w('rn.diff.none') : diffWord(c, x)))))))) : null,
    v.out ? resultFold(run, v) : null,
    h('section', { class: 'tst-sec' }, h('h3', null, w('xt.ev.h'), h('span', { class: 'count' }, w(v.applies < v.evidence.length ? 'rn.ev.countNa' : 'xt.ev.count', { n: v.received, total: v.applies, na: v.evidence.length - v.applies }))), evidenceRows(d, v.evidence, !ended, { graph, key: r.id })),
    h('section', { class: 'tst-sec' }, fold(`${r.id}/io`, w('rn.io'), h('dl', { class: 'xt-uses' }, h('dt', null, w('rn.io.input')), h('dd', null, run.pin.case.input), h('dt', null, w('xt.f.expected')), h('dd', null, run.pin.case.expected),
      run.pin.files.files.map((f) => [h('dt', null, w('rn.io.file')), h('dd', null, f.name, h('code', { class: 'sub' }, f.hash))]), h('dt', null, w('rn.io.evaluators')), h('dd', { id: 'rn-ev-versions' }, run.pin.evaluators?.map((e) => `${e.name} v${e.v}`).join(', ') ?? w('rn.notKept')),
      h('dt', null, w('rn.io.refs')), h('dd', { id: 'rn-refs' }, [...new Set(run.pin.refs.map((x) => x.ref))].join(', ') || '—')), { id: 'rn-io' }))), reviewBox(ctx, r));
}
const lacksLine = (d, run, lacks) => { const by = new Map(); for (const e of lacks) by.set(e.step, [...(by.get(e.step) ?? []), e]); return [...new Set([...by.values()].map((l) => (l[0].by === 'person' ? w('rn.lackReview', { who: reviewer(d, run)?.first ?? '' }) : l[0].kind === 'clip' ? w('rn.lackClip') : stepLabel(run.pin.graph, l[0].step, l[0].stepName))))].join(', '); };
export const reviewer = (d, run) => { const id = run.pin.graph.nodes.find((n) => run.pin.asks.some((a) => a.by === 'person' && a.step === n.id))?.who; return id ? { id, name: person(d, id).name, first: firstName(d, id) } : null; };
const diffWord = (c, x) => (c.id === 'spans' ? w('df.msCut', { ms: x.ms }) : c.id === 'gone' ? w('df.msLeft', { ms: x.ms }) : c.id === 'length' ? `${x.ms} ms` : w('df.differs'));
function resultFold(run, v) {
  const o = v.out;
  if (o.text != null) return h('section', { class: 'tst-sec' }, h('h3', null, w('rn.result'), sample()), h('p', { class: 'out', id: 'rn-out' }, o.text));
  return h('section', { class: 'tst-sec' }, fold(`${run.id}/cuts`, [w(o.cuts ? 'rn.cuts' : 'rn.cutsNone', { n: o.cuts?.length, r: o.review?.length ?? 0 }), sample()], o.cuts ? h('ul', { class: 'cuts', id: 'rn-cuts' }, o.cuts.map((c) => h('li', null, cutLine(c))), (o.review ?? []).map((c) => h('li', { class: 'kept' }, cutLine(c), h('span', { class: 'small' }, c.touches ? w('rn.toReview', { what: c.touches, ms: c.ms }) : w('rn.refused'))))) : h('p', { class: 'muted small' }, w('ck.w.noCuts')), { id: 'rn-result' }));
}
function noReview(d, r, lacks) {
  const rv = reviewer(d, r.run);
  if (!rv || r.run.review || r.verdict.result === 'open' || r.state === 'review') return null;
  return lacks.some((e) => e.by === 'person') ? h('p', { class: 'small muted', id: 'rn-no-review' }, w(lacks.some((e) => e.kind === 'clip') ? 'rn.noReviewClip' : 'rn.noReview', { who: rv.first })) : null;
}
// a review is a person's: here the preview plays the approver, and says so. It stands at the foot of the column, folded when an exact check has already failed the run
function reviewBox(ctx, r) {
  const { d, p } = ctx, run = r.run, rv = reviewer(d, run);
  if (!rv || run.review || r.state !== 'review' || !canEditTest(d, p)) return null;
  const failed = r.verdict.why === 'check';
  const send = (decision) => { const text = document.getElementById('rn-reason').value; if (decision === 'changes' && !text.trim()) { reason[run.id] = { text, bad: true }; redraw(); document.getElementById('rn-reason')?.focus(); return; } delete reason[run.id]; act('xtReview', { project: p.id, id: run.id, by: rv.id, decision, reason: text }); };
  const k = reason[run.id];
  const head = h('span', { class: 'xt-pc-h' }, icon('eye', 's16'), h('b', null, w('xt.pc.h')), h('span', { class: 'muted' }, w('rn.rv.why', { who: rv.first })));
  const form = h('div', { class: 'tst-rv' },
    h('div', { class: `field ${k?.bad ? 'bad' : ''}` }, h('label', { for: 'rn-reason' }, w('rn.rv.reason')), h('input', { class: 'input sm', id: 'rn-reason', value: k?.text ?? '', onInput: (e) => { reason[run.id] = { text: e.target.value }; } }), k?.bad ? h('div', { class: 'err', role: 'alert' }, w('rn.rv.need')) : null),
    h('div', { class: 'actions' }, btn(w('rn.rv.accept', { who: rv.first }), { kind: 'sm', id: 'rn-accept', onClick: () => send('accepted') }), btn(w('rn.rv.changes', { who: rv.first }), { kind: 'sm', id: 'rn-changes', onClick: () => send('changes') })));
  return h('section', { class: 'xt-pc tst-foot', id: 'rn-review', 'aria-label': w('xt.pc.h') }, failed ? fold(`${r.id}/review`, head, form, { id: 'rn-review-fold', start: !!k?.bad }) : [head, form]);
}
// the run to lay beside this one: the one it repeats, or the newest earlier run of the same case
function partner(d, p, r) {
  if (r.verdict.result === 'open') return null;
  if (r.run.again) return runById(d, p.id, r.run.again);
  return rowsOf(d, p.id).find((x) => x.id !== r.id && x.case.id === r.case.id && x.at < r.at && x.verdict.result !== 'open')?.run ?? null;
}

// ---------- a recorded round of a test set ----------
function roundCol(ctx, r) {
  const { route, p } = ctx;
  const n = r.cases.filter((c) => c.result === 'pass').length;
  return h('section', { class: 'tst-wide', 'data-round-open': r.id }, h('div', { class: 'tst-h' }, h('div', { class: 'tst-ht' }, h('h2', { id: 'rn-title', tabindex: '-1' }, w('rn.round', { n: r.n, v: r.version })), verdictMark(n === r.cases.length ? 'pass' : 'fail'), sample()), h('p', { class: 'small muted' }, `${w('rn.roundOf', { n, total: r.cases.length })} · ${w('rn.set', { v: r.setV })} · ${dayTime(r.at)} · ${r.note}`)),
    h('div', { class: 'tst-scroll', 'data-scroll': `round/${r.id}` }, h('table', { class: 'table' }, h('thead', null, h('tr', null, ['case', 'input', 'expected', 'actual', 'result'].map((k) => h('th', null, w(`cs.col.${k}`))))), h('tbody', null, r.cases.map((c) => h('tr', { class: c.result === 'fail' ? 'is-fail' : '', 'data-case': c.case.id }, h('td', null, h('a', { href: sub(route, p, `cases/${c.case.id}`) }, c.case.id), h('div', { class: 'small muted' }, c.case.name)), h('td', null, c.case.input), h('td', null, c.case.expected), h('td', null, c.got), h('td', null, verdictMark(c.result)))))), h('p', { class: 'small muted pad' }, w('rn.roundWhy'))));
}

// ---------- Run test: which kind, which case, which version ----------
function newRun(ctx, caseId, fromId) {
  const { d, p, route } = ctx;
  const g = graphOf(d, p), cases = casesOf(d, p), before = fromId ? runById(d, p.id, fromId) : null;
  const key = `${caseId ?? ''}/${fromId ?? ''}`;
  const kept = ui().st?.[p.id]?.key === key ? ui().st[p.id] : { key };
  const keep = (patch) => setUi({ st: { ...ui().st, [p.id]: { ...kept, ...patch } } });
  const md = modeOf(p), mode = md.tests.includes(kept.mode) ? kept.mode : md.tests[0];
  const cid = [...cases.map((c) => c.id), 'all'].includes(kept.caseId ?? caseId) ? kept.caseId ?? caseId : cases[0]?.id;
  const c = cases.find((x) => x.id === cid) ?? null;
  const today = g.nodes.length ? revisionOf(g) : null;
  const olds = sidesOf(d, p).filter((s) => s.kind === 'draft' && s.version !== today).map((s) => ({ rev: s.version, run: Object.values(s.rows)[0].run }));
  const versions = [...(today ? [[today, w('rn.new.today', { rev: today })]] : []), ...[...new Map(olds.map((o) => [o.rev, o])).values()].reverse().map((o) => [o.rev, w('rn.new.old', { rev: o.rev, run: o.run })])];
  const ver = versions.some(([x]) => x === kept.version) ? kept.version : versions[0]?.[0];
  const from = ver && ver !== today ? olds.find((o) => o.rev === ver)?.run : null;
  const sets = fileSetsOf(d, p), files = sets.find((s) => s.id === (kept.filesId ?? filesFor(d, p, cid))) ?? sets[0] ?? null;
  const manual = mode === 'manual-mcp';
  const lacks = manual ? [] : sampleLacks(d, p, { from: from ? runById(d, p.id, from)?.pin : null });
  const tools = lacks.filter((l) => l.kind === 'tool'), hard = lacks.length > tools.length;
  const ready = c || cid === 'all', edit = canEditTest(d, p);
  // Skills and notes that today's draft may not use: said here, with one press that mends them
  const pins = md.contract && (manual || !from) ? g.nodes.flatMap((n) => problemsOf(d, p, n)).filter((x) => !x.optional) : [];
  const okRun = !pins.length && edit && ready && files && !hard && (!tools.length || kept.standIn);
  const start = () => { const out = act('stRun', { project: p.id, caseIds: cid === 'all' ? cases.map((x) => x.id) : [cid], filesId: files.id, from, again: before && before.pin.case.id === cid ? before.id : undefined, standIn: !!kept.standIn }); if (out.id) go(sub(route, p, `run/${out.ids.at(-1)}`)); };
  const setup = () => { if (cid === 'all') { const out = act('xtCreateAll', { project: p.id, client: ui().xt?.[p.id]?.client ?? 'claude-code' }); if (out.id) go(url.xt(route.company, p.id, out.id)); return; } setUi({ xt: { ...ui().xt, [p.id]: { ...ui().xt?.[p.id], caseId: cid, filesId: files?.id } } }, { silent: true }); go(url.xt(route.company, p.id)); };
  const kind = (id) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: 'rn-mode', id: `rn-mode-${id}`, checked: mode === id, onChange: () => keep({ mode: id, }) }), h('span', null, h('b', null, w(id === 'simulated' ? 'rn.mode.sample' : 'rn.mode.manual')), h('span', { class: 'ink2' }, w(`rn.new.${id}`))));
  return h('section', { class: 'tst-wide', id: 'rn-new' }, h('div', { class: 'tst-h' }, h('h2', { id: 'rn-title', tabindex: '-1' }, w(before ? 'rn.new.again' : 'ts.run', { id: before?.id })), before ? h('p', { class: 'small muted' }, w('rn.new.againWhy')) : null),
    h('div', { class: 'tst-scroll', 'data-scroll': 'new' }, h('div', { class: 'tst-form' },
      h('fieldset', null, h('legend', null, w('rn.new.kind')), md.tests.map(kind), (md.planned ?? []).map((id) => h('label', { class: 'pick off' }, h('input', { type: 'radio', name: 'rn-mode', id: `rn-mode-${id}`, disabled: true }), h('span', null, h('b', null, w(`rn.mode.${id}`)), h('span', { class: 'ink2' }, w(`rn.new.${id}`)))))),
      cases.length ? h('div', { class: 'three' },
        h('div', { class: 'field' }, h('label', { for: 'rn-case' }, w('xt.f.case')), select('rn-case', w('xt.f.case'), [...(cases.length < 2 ? [] : [['all', w('rn.new.all', { n: cases.length })]]), ...cases.map((x) => [x.id, `${x.id} · ${x.name}`])], cid, (v) => keep({ caseId: v, filesId: undefined }))),
        h('div', { class: 'field' }, h('label', { for: 'rn-version' }, w('rn.new.version')), manual ? h('span', { class: 'xt-val' }, today ? w('rn.new.today', { rev: today }) : '—') : select('rn-version', w('rn.new.version'), versions, ver, (v) => keep({ version: v }))),
        cid !== 'all' && sets.length && sets[0].kind !== 'words' ? h('div', { class: 'field' }, h('label', { for: 'rn-files' }, w('xt.f.files')), select('rn-files', w('xt.f.files'), sets.map((s) => [s.id, s.kind === 'project' ? w('xt.files.project') : s.name]), files?.id, (v) => keep({ filesId: v }))) : null)
        : h('p', null, w('rn.new.noCases'), ' ', h('a', { href: sub(route, p, 'cases/new') }, w('cs.add'))),
      c ? h('dl', { class: 'xt-case' }, h('dt', null, w('rn.io.input')), h('dd', null, c.input), h('dt', null, w('xt.f.expected')), h('dd', null, c.expected)) : null,
      !sets.length ? h('p', { class: 'st block' }, icon('block', 's16'), w('xt.no.files')) : null,
      lacks.length ? h('div', { class: 'tst-lacks', id: 'rn-lacks', role: 'status' }, h('b', null, w(hard ? 'rn.new.design' : 'rn.new.lacks')), h('ul', { class: 'xt-lacks' }, lacks.map((l) => h('li', null, h('span', { class: 'st wait' }, icon('warn', 's16')), h('span', null, l.text, ' ', l.node && g.nodes.some((n) => n.id === l.node) ? h('a', { href: url.wf(route.company, p.id, { step: l.node }) }, w('rn.new.goStep')) : null))))) : null,
      pins.length ? h('div', { class: 'tst-lacks', id: 'rn-context', role: 'status' }, h('b', null, w('xt.no.context')), contextProblems(ctx, pins)) : null,
      tools.length && !hard ? h('div', { class: 'xt-pc', id: 'rn-pc' }, h('span', { class: 'xt-pc-h' }, icon('eye', 's16'), h('b', null, w('xt.pc.h'))), h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'rn-standin', checked: !!kept.standIn, onChange: (e) => keep({ standIn: e.target.checked }) }), w('rn.new.standIn', { tool: [...new Set(tools.map((l) => d.tools[l.tool]?.name ?? l.tool))].join(', ') }))) : null,
      !edit ? h('p', { class: 'muted' }, w('xt.no.role')) : null,
      h('div', { class: 'actions' }, manual ? btn(w(cid === 'all' ? 'rn.new.setupAll' : 'rn.new.setup', { n: cases.length }), { kind: 'primary', id: 'rn-setup', disabled: !edit || !cases.length || !!pins.length, onClick: setup }) : btn(w(cid === 'all' ? 'rn.new.goAll' : 'rn.new.go', { n: cases.length }), { kind: 'primary', id: 'rn-go', disabled: !okRun, 'aria-describedby': lacks.length ? 'rn-lacks' : null, onClick: start }), h('a', { class: 'btn ghost', href: sub(route, p, before ? `run/${before.id}` : '') }, w('shell.cancel'))),
      files?.files?.length && cid !== 'all' ? h('p', { class: 'small muted' }, files.files.map((f) => `${f.name} (${size(f.size)})`).join(', '), ' ', sample()) : null)));
}
export { clockOf };
