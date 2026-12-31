// What opens in the panel at the right when a status, a step or an activity line is pressed. Each kind has its own address (router.js).
import { listOf, rowsEl, runEl, runOf } from '../workflow/fill.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { statusMark, who, sample, btn, soonBtn, avatar } from '../ui/parts.js';
import { ago, dayTime, day, size, dur } from '../ui/format.js';
import { dispatch } from '../store.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { setCases } from '../testing/sets.js';
import { toolOk } from '../resources.js';
import { byWords } from './numbers.js';
import { graphOf, person, firstOf, canEdit, validate, testSummary, runsOf, runWindow, fileSlots, caseCount } from '../model.js';

const kindLine = (ic, text) => [icon(ic, 's16'), text];
const kv = (pairs) => h('dl', { class: 'kv' }, pairs.filter(Boolean).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
const sec = (title, ...kids) => h('section', null, title ? h('h3', null, title) : null, ...kids);

export function renderEvidence(ctx, ref) {
  const fn = KINDS[ref.kind];
  const out = fn ? fn(ctx, ref) : null;
  return out ?? { kind: kindLine('warn', w('ov.evidence')), title: w('ev.notFound'), body: [] };
}

const KINDS = {
  step(ctx, ref) {
    const { d, p } = ctx;
    const g = graphOf(d, p);
    const n = g.nodes.find((x) => x.id === ref.id);
    if (!n) return null;
    const t = d.nodeTypes[n.type];
    const issues = validate(d, p).filter((i) => i.node === n.id), calm = d.live && listOf(d, p).calm(n.id) ? 'todo' : 'block';
    const ins = g.edges.filter((e) => e.to === n.id).map((e) => g.nodes.find((x) => x.id === e.from)?.name ?? g.groups.find((x) => x.id === e.from)?.label).filter(Boolean);
    const outs = g.edges.filter((e) => e.from === n.id).map((e) => `${g.nodes.find((x) => x.id === e.to)?.name ?? e.to}${e.label ? ` (${e.label})` : ''}`);
    const group = g.groups.find((x) => x.kind === 'loop' && x.nodes.includes(n.id));
    const phase = g.groups.find((x) => x.kind === 'phase' && x.nodes.includes(n.id));
    const tool = n.tool ? d.tools[n.tool] : null;
    const slot = n.file ? fileSlots(d, p).find((s) => s.slot === n.file) : null;
    const reads = (n.uses ?? []).map((s) => { const f = p.files[s]; const node = g.nodes.find((x) => x.file === s); return `${node?.name ?? s}: ${f ? f.name : w('ev.file.missing')}`; });
    return {
      kind: kindLine(t.icon, t.word), title: n.name,
      body: [
        sec(w('ev.step.does'), h('p', null, n.purpose), h('p', { class: 'small muted' }, t.does)),
        sec(w('ev.step.lacks'), issues.length
          ? h('div', { class: 'rows', style: { display: 'grid', gap: '8px' } }, issues.map((i) => h('div', { style: { border: 0, display: 'flex', gap: '8px' } }, h('span', { class: `st ${calm}` }, icon(calm === 'todo' ? 'todo' : 'warn')), h('span', null, i.text,
            i.kind === 'tool' && !d.live ? [' ', h('button', { type: 'button', class: 'link-btn', onClick: (e) => ctx.open({ kind: 'tool', id: i.tool }, e.currentTarget) }, w('next.toolOpen'))] : null,
            i.kind === 'file' && !d.live ? [' ', h('button', { type: 'button', class: 'link-btn', onClick: (e) => ctx.open({ kind: 'file', id: i.slot }, e.currentTarget) }, w('ev.file.title', { name: '' }).replace(': ', ''))] : null))))
          : h('p', { class: 'st ok' }, icon('ok'), w('ev.step.nothing'))),
        sec(null, kv([
          ins.length ? [w('ev.step.inputs'), ins.join(', ')] : null,
          outs.length ? [w('ev.step.outputs'), outs.join(', ')] : null,
          n.capability ? [w('ct.capability'), n.capability] : null,
          tool ? [w('ev.step.tool'), h('button', { type: 'button', class: 'link-btn', onClick: (e) => ctx.open({ kind: 'tool', id: tool.id }, e.currentTarget) }, `${tool.name}${tool.version ? ` ${tool.version}` : ` · ${w('ev.tool.proposed')}`}`)] : null,
          slot ? [w('ev.step.reads'), slot.file ? `${slot.file.name} · ${size(slot.file.size)}` : h('span', { class: `st ${calm}` }, icon(calm === 'todo' ? 'todo' : 'warn'), w('ev.file.missing'))] : null,
          reads.length ? [w('ev.step.reads'), reads.join(' · ')] : null,
          phase ? [w('ev.step.phase'), phase.label] : null,
          group ? [w('ev.step.loop'), group.label] : null,
          group ? [w('ev.step.limit'), w('ev.step.limitVal', { max: group.limit.maxItems, retries: group.limit.retries })] : null,
          group ? [w('ev.step.exit'), group.exit] : null,
          n.conditions ? [w('ev.step.conditions'), h('div', null, n.conditions.map((c) => h('div', null, h('b', null, c.label), h('span', { class: 'muted' }, ` · ${c.when}`))))] : null,
          n.who ? [w('ev.step.who'), who(d, n.who)] : null,
        ])),
        sec(null, h('a', { class: 'btn', id: 'step-canvas', href: url.wf(ctx.route.company, p.id, { step: n.id }) }, icon('workflow', 's16'), w('ev.step.onCanvas'))),
      ],
    };
  },

  file(ctx, ref) {
    const { d, p } = ctx;
    const s = fileSlots(d, p).find((x) => x.slot === ref.id);
    if (!s) return null;
    const editable = canEdit(d, p);
    const name = s.node?.name ?? s.slot;
    const input = h('input', { type: 'file', hidden: true, onChange: (e) => { const f = e.target.files[0]; if (f) dispatch('attachFile', { project: p.id, slot: s.slot, name: f.name, size: f.size }); } });
    return {
      kind: kindLine('file', w('ev.file.title', { name: '' }).replace(': ', '')), title: name,
      body: [
        sec(null, kv([
          [w('ev.appr.status'), s.file ? h('span', { class: 'st ok' }, icon('ok'), `${s.file.name} · ${size(s.file.size)}`) : h('span', { class: 'st block' }, icon('block'), w('ev.file.missing'))],
          s.file ? ['', w('ev.file.attached', { when: ago(s.file.addedAt), who: person(d, s.file.addedBy).name })] : null,
          [w('ev.file.readBy'), s.readers.map((r) => r.name).join(', ') || '—'],
        ])),
        editable ? sec(null, h('div', { class: 'actions' },
          !s.file && p.sample?.slot === s.slot ? btn(w('ev.file.sample'), { kind: 'primary', icon: 'attach', onClick: () => dispatch('attachFile', { project: p.id, slot: s.slot, name: p.sample.name, size: p.sample.size }) }) : null,
          btn(w('ev.file.choose'), { 'data-attach': '', icon: 'upload', onClick: () => input.click() }), input,
          s.file ? btn(w('ev.file.detach'), { kind: 'ghost', onClick: () => dispatch('detachFile', { project: p.id, slot: s.slot }) }) : null),
        h('p', { class: 'tiny muted' }, w('ev.file.note'))) : null,
      ],
    };
  },

  tool(ctx, ref) {
    const { d, p } = ctx;
    const t = d.tools[ref.id];
    if (!t) return null;
    const usedBy = Object.values(d.graphs).flatMap((g) => g.nodes.filter((n) => n.tool === t.id).map((n) => ({ n, proj: d.projects[g.project] }))).filter((x) => x.proj && x.proj.company === p.company);
    const proposed = !toolOk(t);
    return {
      kind: kindLine('tool', proposed ? w('ev.tool.title', { name: '' }).replace(': ', '') : t.kind), title: t.name,
      tag: proposed && !d.live ? h('span', { class: 'tag' }, w('truth.simulated')) : null,
      body: [
        sec(null, kv([
          [w('ev.tool.status'), !proposed ? (t.stands ? h('span', { class: `st ${t.status === 'approved' ? 'ok' : 'todo'}` }, t.status === 'approved' ? icon('ok') : null, t.stands) : h('span', { class: 'st ok' }, icon('ok'), w('ev.tool.approvedV', { v: t.version })))
            : t.candidate?.state === 'approved' ? h('span', { class: 'st wait' }, icon('wait'), w('ev.tool.candApproved', { by: t.candidate.by === d.me ? w('shell.you').toLowerCase() : person(d, t.candidate.by).name }))
              : t.candidate?.state === 'declined' ? h('span', { class: 'st block' }, icon('block'), w('ev.tool.candDeclined', { by: t.candidate.by === d.me ? w('shell.you').toLowerCase() : person(d, t.candidate.by).name }))
                : h('span', { class: 'st block' }, icon('block'), w('ev.tool.proposed'))],
          t.candidate ? [w('ev.tool.builtBy'), w('ev.tool.builtWhere')] : null,
          t.candidate ? [w('ev.tool.decided'), h('span', null, who(d, t.candidate.by), ` · ${dayTime(t.candidate.at)}`)] : null,
          proposed ? d.live ? null : [w('ev.tool.by'), h('span', { class: 'who' }, avatar(d, 'agent', 'sm'), t.proposedBy)] : t.owner == null ? null : [w('settings.f.owner'), who(d, t.owner)],
          proposed && !d.live ? [w('ev.tool.when'), ago(t.proposedAt)] : null,
          proposed && !d.live ? [w('ev.tool.reviewer'), who(d, t.reviewer)] : null,
          [w('ev.tool.usedBy'), usedBy.map((x) => `${x.n.name} (${x.proj.name})`).join(', ') || '—'],
        ])),
        sec(w('ev.step.does'), h('p', null, t.purpose)),
        t.why ? sec(w('ev.tool.why'), h('p', null, t.why)) : null,
        t.inputs ? sec(w('ev.tool.inputs'), h('table', { class: 'table' }, h('tbody', null, t.inputs.map((i) => h('tr', null, h('td', null, h('b', null, i.name), i.required ? '' : h('span', { class: 'muted' }, ' optional')), h('td', { class: 'mono' }, i.type), h('td', { class: 'muted small' }, i.note ?? '')))))) : null,
        t.outputs ? sec(w('ev.tool.outputs'), h('table', { class: 'table' }, h('tbody', null, t.outputs.map((o) => h('tr', null, h('td', null, h('b', null, o.name)), h('td', { class: 'mono' }, o.type)))))) : null,
        t.permissions ? sec(w('ev.tool.perm'), h('p', null, t.permissions)) : null,
        t.tests ? sec(w('ev.tool.tests'), h('p', null, t.tests)) : null,
        t.candidate ? sec(null, h('a', { class: 'btn', id: 'ev-tool-thread', href: url.pg(ctx.route.company, d.threads[t.candidate.thread]?.project ?? p.id, t.candidate.thread, 'msg', t.candidate.item) }, icon('chat', 's16'), w('ev.tool.thread'))) : null,
        proposed ? sec(null, h('div', null, soonBtn(w('ev.tool.build'), { icon: 'code' })), h('p', { class: 'small muted' }, w('ev.tool.buildLater'))) : null,
      ],
    };
  },

  testrun(ctx, ref) {
    const { d, p, route } = ctx;
    const t = testSummary(d, p);
    if (!t) return KINDS.tests(ctx, ref);
    const run = t.runs.find((r) => r.id === ref.id) ?? t.latest;
    const cases = setCases(d, p, run.setV ?? 1);
    const { passed, total } = run;
    const got = (c) => run.gotForFailed?.[c.id] ?? c.got;
    return {
      kind: kindLine('flask', w('ov.ev.tests')), title: run.today ? w('ev.tests.titleToday') : w('ev.tests.title', { id: run.id }), tag: sample(),
      body: [
        sec(null, h('p', { class: `st ${run.failed.length ? (cases.some((c) => c.critical && run.failed.includes(c.id)) ? 'block' : 'wait') : 'ok'}` }, icon(run.failed.length ? 'fail' : 'ok'), w('ev.tests.summary', { passed, total, v: run.version })),
          h('p', { class: 'small muted' }, `${dayTime(run.at)} · ${run.note}`)),
        sec(null, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, [w('ev.tests.case'), w('ev.tests.input'), w('ev.tests.expected'), w('ev.tests.got'), w('ev.tests.result')].map((x) => h('th', null, x)))),
          h('tbody', null, cases.map((c) => {
            const fail = run.failed.includes(c.id), none = run.notRun.includes(c.id), own = run.runs?.[c.id];
            return h('tr', { 'data-case': c.id, 'data-result': none ? 'none' : fail ? 'fail' : 'pass' },
              h('td', { class: 'nowrap' }, h('b', null, c.id), c.critical ? h('div', null, h('span', { class: 'tag' }, w('ev.tests.critical'))) : null, h('div', { class: 'tiny muted' }, c.name)),
              h('td', { class: 'small' }, c.input), h('td', { class: 'small' }, c.expected), h('td', { class: `small cell ${none ? '' : fail ? 'bad' : 'good'}` }, none ? '—' : own ? h('a', { href: url.page(route.company, p.id, 'testing', `run/${own}`) }, own) : got(c)),
              h('td', { class: `cell ${none ? '' : fail ? 'bad' : 'good'}` }, statusMark(none ? 'todo' : fail ? 'block' : 'ok', w(none ? 'ev.tests.notRun' : fail ? 'ev.tests.fail' : 'ev.tests.pass'))));
          }))))),
        sec(w('ev.tests.history'), h('div', { class: 'rows' }, t.history.slice().reverse().map((r) => h('button', { type: 'button', class: 'row-btn', style: { gridTemplateColumns: '1fr auto', padding: '8px 0', borderTop: '1px solid var(--line)' }, 'aria-current': r.id === run.id ? 'true' : null, onClick: (e) => ctx.open({ kind: 'testrun', id: r.id }, e.currentTarget) },
          h('span', null, h('b', null, `${r.passed}/${r.total}`), ` · ${r.version} · ${r.note}`), h('span', { class: 'muted small nowrap' }, `${ago(r.at)}${r.id === run.id ? ' ·  ◂' : ''}`))))),
        sec(null, h('a', { class: 'btn', id: 'ev-rerun', href: url.page(route.company, p.id, 'testing', 'new/all') }, icon('flask', 's16'), w('ev.tests.rerun'))),
      ],
    };
  },

  tests(ctx) {
    return { kind: kindLine('flask', w('ov.ev.tests')), title: w('ev.tests.titleSet'), body: [sec(null, h('p', null, w('ev.tests.none')), h('p', { class: 'small muted' }, w(caseCount(ctx.d, ctx.p) ? 'chk.tests.notRunWhy' : 'chk.tests.why', { n: caseCount(ctx.d, ctx.p) })), h('div', null, h('a', { class: 'btn', id: 'ev-testing', href: url.page(ctx.route.company, ctx.p.id, 'testing', 'cases') }, icon('flask', 's16'), w('next.confirmCasesOpen'))))] };
  },

  approval(ctx) {
    const { d, p } = ctx;
    const ap = p.approval;
    if (!ap) return { kind: kindLine('person', w('ov.ev.approval')), title: w('ov.ev.approvalNone'), body: [sec(null, h('p', null, w('ev.appr.none')), h('p', { class: 'small muted' }, p.versions.length ? w('chk.appr.todoWhy') : w('chk.appr.noVersionWhy')))] };
    const t = testSummary(d, p);
    const reviewer = person(d, ap.reviewer);
    const version = p.versions.find((v) => v.id === ap.version);
    const pending = ap.status === 'pending';
    return {
      kind: kindLine('person', w('ov.ev.approval')), title: w('ev.appr.title', { v: ap.version }),
      body: [
        sec(null, kv([
          [w('ev.appr.status'), pending ? h('span', { class: 'st wait' }, icon('wait'), w('ev.appr.pending')) : h('span', { class: 'st ok' }, icon('ok'), w('ev.appr.approved', { when: ago(ap.decidedAt) }))],
          [w('ev.appr.reviewer'), h('span', null, who(d, ap.reviewer), h('div', { class: 'tiny muted' }, reviewer.title))],
          [w('ev.appr.asked'), who(d, ap.requestedBy)],
          [w('ev.appr.when'), dayTime(ap.requestedAt)],
          ap.remindedAt ? [w('ev.appr.reminded'), ago(ap.remindedAt)] : null,
          version ? [w('ev.version.note'), version.note] : null,
          ap.note ? [w('ev.appr.note'), h('span', { class: 'quote' }, ap.note)] : null,
        ])),
        t ? sec(w('ev.appr.evidence'), h('button', { type: 'button', class: 'row-btn', style: { gridTemplateColumns: '1fr auto', padding: '10px 12px', border: '1px solid var(--line)', borderRadius: '6px' }, onClick: (e) => ctx.open({ kind: 'testrun', id: t.latest.id }, e.currentTarget) },
          h('span', null, h('b', null, w('ev.tests.summary', { passed: t.passed, total: t.total, v: t.latest.version })), ' ', sample()), icon('chevRight', 's16'))) : null,
        pending ? sec(null, h('div', { class: 'actions' },
          ap.requestedBy === d.me ? btn(w('ev.appr.remind', { first: firstOf(reviewer.name) }), { icon: 'bell', onClick: () => dispatch('remind', { project: p.id }) }) : null,
          soonBtn(w('ev.appr.decide'))),
        h('p', { class: 'small muted' }, w('ev.appr.decideLater', { name: reviewer.name }))) : null,
      ],
    };
  },

  run(ctx, ref) {
    const { d, p } = ctx;
    const r = runsOf(d, p).find((x) => x.id === ref.id);
    if (!r) return null;
    const step = graphOf(d, p).nodes.find((n) => n.id === r.failedStep);
    return {
      kind: kindLine('pulse', w('ov.ev.run')), title: w('ev.run.title', { id: r.id }), tag: sample(),
      body: [
        sec(null, kv([
          [w('ev.run.status'), statusMark(r.status === 'failed' ? 'block' : 'ok', w(`run.${r.status}`))],
          [w('ev.run.started'), `${dayTime(r.startedAt)} (${ago(r.startedAt)})`],
          [w('ev.run.duration'), dur(r.durationMs)],
          [w('ev.run.version'), r.version],
          r.costUsd != null ? [w('ev.run.cost'), `$${r.costUsd.toFixed(4)} · ${w('ev.run.tokens', { tin: r.tokensIn, tout: r.tokensOut })} · ${r.model}`] : null,
          [w('ev.run.trigger'), r.trigger],
          step ? [w('ev.run.step'), step.name] : null,
        ])),
        sec(w('ev.run.input'), h('div', { class: 'code' }, r.input)),
        r.output ? sec(w('ev.run.output'), h('div', { class: 'code' }, r.output)) : null,
        r.error ? sec(w('ev.run.error'), h('div', { class: 'banner bad' }, icon('warn'), r.error)) : null,
        sec(null, h('div', null, soonBtn(w('ev.run.trace'), { icon: 'list' })), h('p', { class: 'small muted' }, w('ev.run.traceLater'))),
      ],
    };
  },

  // a test round or a run the server counted: what its row says. Its answers, case by case, are not read here
  ran(ctx, ref) {
    const r = ctx.p.live?.ran.rows.find((x) => x.id === ref.id);
    if (!r) return null;
    return { kind: kindLine(r.kind === 'test' ? 'flask' : 'pulse', w('ov.ran')), title: w(r.kind === 'test' ? 'ov.dot.test' : 'ov.dot.run', { v: r.version }),
      body: [sec(null, kv([[w('ov.ran.result'), statusMark(r.ok ? 'ok' : 'block', r.of ? w('ov.dot.passed', { a: r.passed, b: r.of }) : w(r.ok ? 'ov.dot.ok' : 'ov.dot.bad'))], [w('ev.run.started'), `${dayTime(r.at)} (${ago(r.at)})`], [w('ev.run.duration'), dur(r.ms)], [w('ov.ran.by'), byWords(r)], ['ID', r.id]])), r.id.startsWith('T-') ? h('a', { class: 'btn sm', href: url.page(ctx.route.company, ctx.p.id, 'testing', `run/${r.id}`) }, w('ov.ran.open')) : null] };
  },

  runs(ctx, ref) {
    const { d, p } = ctx;
    const id = ref.id ?? 'all-30';
    let rows;
    const [filter, n] = id.split('-');
    const days = Number(n) || 30;
    rows = runWindow(d, p, days);
    if (filter === 'failed') rows = rows.filter((r) => r.status === 'failed');
    const title = filter === 'failed' ? w('ev.runs.titleFailed', { days }) : w('ev.runs.title', { days });
    const failedOnly = id.startsWith('failed-');
    const base = /^(all|failed)-/.test(id) ? id.split('-')[1] : null;
    if (!runsOf(d, p).length) return { kind: kindLine('pulse', w('ov.ops')), title, body: [sec(null, h('p', null, w('ov.ops.none')), h('div', null, h('a', { class: 'btn', href: url.page(ctx.route.company, p.id, 'runs') }, icon('pulse', 's16'), w('next.runsOpen'))))] };
    return {
      kind: kindLine('pulse', w('ov.ops')), title, tag: sample(),
      body: [
        base ? sec(null, h('div', { class: 'seg', role: 'group', 'aria-label': title },
          h('button', { type: 'button', 'aria-pressed': failedOnly ? 'false' : 'true', onClick: () => ctx.open({ kind: 'runs', id: `all-${base}` }) }, w('ev.runs.all')),
          h('button', { type: 'button', 'aria-pressed': failedOnly ? 'true' : 'false', onClick: () => ctx.open({ kind: 'runs', id: `failed-${base}` }) }, w('ev.runs.failedOnly')))) : null,
        sec(w('ev.runs.count', { n: rows.length }), rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, [w('ev.run.title', { id: '' }).trim(), w('ev.run.status'), w('ev.run.started'), w('ev.run.duration'), w('ev.run.cost'), w('ev.run.version')].map((x) => h('th', null, x)))),
          h('tbody', null, rows.map((r) => h('tr', { class: 'click', tabindex: '0', onClick: (e) => ctx.open({ kind: 'run', id: r.id }, e.currentTarget), onKeydown: (e) => { if (e.key === 'Enter') ctx.open({ kind: 'run', id: r.id }, e.currentTarget); } },
            h('td', null, h('b', null, r.id), h('div', { class: 'tiny muted' }, r.error ?? r.input)),
            h('td', null, statusMark(r.status === 'failed' ? 'block' : 'ok', w(`run.${r.status}`))),
            h('td', { class: 'nowrap small' }, dayTime(r.startedAt)), h('td', { class: 'nowrap small' }, dur(r.durationMs)),
            h('td', { class: 'nowrap small', title: r.tokensIn != null ? w('ev.run.tokens', { tin: r.tokensIn, tout: r.tokensOut }) : null }, r.costUsd != null ? `$${r.costUsd.toFixed(4)}` : '—'), h('td', { class: 'small' }, r.version))))))
          : h('p', { class: 'muted' }, w('ev.runs.none'))),
      ],
    };
  },

  validation(ctx) {
    const { d, p } = ctx;
    const issues = validate(d, p);
    if (d.live) { const l = listOf(d, p); return { kind: kindLine('check', w('lk.title')), title: l.words, body: [
      l.fill.length ? sec(null, rowsEl(ctx, l, l.fill, 'ev-fill')) : null, l.also.length ? sec(w('st.laterT'), rowsEl(ctx, l, l.also, 'ev-also')) : null, ((run) => (run ? sec(w('ar.h'), h('p', { class: 'small muted' }, w('ar.lead')), run) : null))(runEl(ctx, runOf(ctx), 'ev-run'))] }; }
    return {
      kind: kindLine('check', w('ov.ev.validation')), title: issues.length ? (issues.length === 1 ? w('ov.ev.validationOne') : w('ov.ev.validationVal', { n: issues.length })) : w('ov.ev.validationOk'),
      body: [
        sec(null, h('p', { class: 'small ink2' }, w('ev.val.lead'))),
        sec(null, issues.length ? h('div', { style: { display: 'grid', gap: '10px' } }, issues.map((i) => h('div', { style: { display: 'grid', gridTemplateColumns: '20px 1fr auto', gap: '10px', alignItems: 'start' } },
          h('span', { class: 'st block' }, icon('warn')), h('span', null, i.text),
          i.node ? h('button', { type: 'button', class: 'btn sm', onClick: (e) => ctx.open({ kind: 'step', id: i.node }, e.currentTarget) }, w('ev.val.open')) : null)))
          : h('p', { class: 'st ok' }, icon('ok'), w('ev.val.ok'))),
      ],
    };
  },

  version(ctx, ref) {
    const { d, p } = ctx;
    const v = p.versions.find((x) => x.id === ref.id);
    if (!v) return null;
    const live = p.deployment?.version === v.id;
    return {
      kind: kindLine('release', w('ov.fact.version')), title: w('ev.version.title', { v: v.id }),
      body: [
        sec(null, kv([
          [w('ev.appr.status'), live ? h('span', { class: 'st ok' }, icon('rocket'), w('ev.version.active', { target: p.deployment.target, when: ago(p.deployment.at) })) : h('span', { class: 'st todo' }, icon('todo'), w('ev.version.notActive'))],
          ['', w('ev.version.saved', { when: ago(v.savedAt), who: person(d, v.savedBy).name })],
          [w('ev.version.note'), v.note],
        ])),
        sec(null, h('div', null, soonBtn(w('ev.version.diff'))), h('p', { class: 'small muted' }, w('ev.version.diffLater'))),
      ],
    };
  },

  thread(ctx) {
    const { route, p } = ctx;
    return { kind: kindLine('chat', w('thread.title')), title: p.name, body: [sec(null, p.thread ? h('a', { class: 'btn', href: url.page(route.company, p.id, 'start') }, w('ev.thread.open')) : h('p', null, w('thread.none')))] };
  },

  settings(ctx) {
    const { route, p } = ctx;
    return { kind: kindLine('settings', w('menu.settings')), title: w('ev.settings.title'), body: [sec(null, h('a', { class: 'btn', href: url.page(route.company, p.id, 'settings') }, w('ev.settings.open')))] };
  },
};
