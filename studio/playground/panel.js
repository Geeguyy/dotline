// The right panel of the Agent Playground: Setup · Activity · Run info. Every text here is the fixture's own: the instructions,
// the skill, a file read, the code written, the test output, the diff. Changes to the setup are this thread's only.
import { h } from '../ui/dom.js';
import { agentSkill } from '../resources.js';
import { icon } from '../ui/icons.js';
import { btn, laterNote } from '../ui/parts.js';
import { dayTime, dur, size } from '../ui/format.js';
import { dispatch } from '../store.js';
import { callsEl } from '../live/parts.js';
import { whenceEl } from '../live/whence.js';
import { runUsage } from '../live/usage.js';
import { w } from '../words.js';
import { person, canEdit } from '../model.js';
import { modeOf } from '../mode.js';
import { liveVersion } from '../live/agentParts.js';
import { choiceIn, projectChooser, untested } from '../live/chooser.js';
import { setOfRun } from '../live/standing.js';
import { MODELS, AGENT_TOOLS, costOf } from '../fixtures/agents.js';
import { contextItems, tok } from './script.js';
import { effectiveSetup, totals, eventCost } from './rows.js';
import { liveShare, liveOfThread, stop } from './engine.js';
import { stState, stIcon, fmtTokens, costText } from './chat.js';

const openText = new Set(); // which long texts of Setup are unfolded (memory only)

function fold(id, label, text, { mono = false, meta } = {}) {
  const open = openText.has(id);
  return h('div', { class: 'fold-t' },
    h('button', { type: 'button', class: 'fold-h', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': `ft-${id}`, id: `fh-${id}`,
      onClick: (e) => { if (open) openText.delete(id); else openText.add(id); e.currentTarget.dispatchEvent(new CustomEvent('redraw', { bubbles: true })); } },
      icon(open ? 'chevDown' : 'chevRight', 's16'), h('span', { class: 't' }, label), meta ? h('span', { class: 'muted tiny' }, meta) : null),
    open ? h('pre', { class: `code ${mono ? '' : 'prose'}`, id: `ft-${id}` }, text) : null);
}

// ---------- Setup ----------
export function setupTab(ctx, t) {
  const { d, p } = ctx;
  const s = effectiveSetup(d, p, t);
  const editable = canEdit(d, p);
  const lib = d.agentLib[s.agent];
  const thisOnly = (part) => (s.differs.includes(part) ? h('span', { class: 'tag plain', title: w('pg.set.thisTip') }, w('pg.set.this')) : null);
  const items = contextItems(d, p);
  const busy = !!liveOfThread(t.id);

  const versionRow = (v) => {
    const can = v.state === 'approved';
    const on = v.v === s.version;
    if (v.stand) return liveVersion(d, t, lib, v, on);
    return h('label', { class: `ver ${can ? '' : 'off'} ${on ? 'on' : ''}` },
      h('input', { type: 'radio', name: `ver-${t.id}`, value: v.v, checked: on, disabled: !can || !editable || busy, 'aria-describedby': can ? null : `why-${v.v}`, onChange: () => dispatch('pgSetup', { thread: t.id, patch: { agent: s.agent, version: v.v, budget: undefined } }) }),
      h('span', { class: 'v-main' }, h('b', null, `${lib.name} ${v.v}`), ' ',
        h('span', { class: `st ${can ? 'ok' : 'todo'}` }, icon(can ? 'ok' : 'lock', 's16'), w(can ? (v.inUse ? 'pg.set.inUse' : 'pg.set.approved') : 'pg.set.candidate'))),
      h('span', { class: 'v-sub small muted', id: can ? null : `why-${v.v}` }, can ? !v.approvedBy ? w('pg.set.liveBy') : w('pg.set.approvedBy', { name: person(d, v.approvedBy).name, when: dayTime(v.approvedAt) }) : v.reason));
  };

  const budgetField = (key, label, step) => h('label', { class: 'bfield' }, h('span', { class: 'small' }, label),
    h('input', { class: 'input num', type: 'number', min: key === 'usd' ? '0.01' : '1', step, id: `budget-${key}`, value: s.budget[key] == null ? '' : String(s.budget[key]), placeholder: s.budget[key] == null ? '—' : null, disabled: !editable || busy,
      onChange: (e) => { const v = Number(e.target.value); if (!(v > 0) || v === s.budget[key]) return; dispatch('pgSetup', { thread: t.id, patch: { budget: { ...s.budget, [key]: v } } }); } }));

  return h('div', { class: 'tab-b setup' },
    s.differs.length ? h('div', { class: 'differs', role: 'status' },
      h('span', null, icon('warn', 's16'), w('pg.set.differs', { what: s.differs.map((x) => w(`pg.set.part.${x}`)).join(', ') })),
      editable ? btn(w('pg.set.reset'), { kind: 'sm', id: 'setup-reset', onClick: () => dispatch('pgSetupReset', { thread: t.id }) }) : null)
      : h('p', { class: 'tiny muted' }, w('pg.set.same')),

    h('section', { 'aria-labelledby': 'set-agent' }, h('h3', { id: 'set-agent' }, w('pg.set.agent'), thisOnly('agent')),
      h('select', { class: 'select', id: 'setup-agent', 'aria-labelledby': 'set-agent', disabled: !editable || busy, onChange: (e) => dispatch('pgSetup', { thread: t.id, patch: { agent: e.target.value, version: d.agentLib[e.target.value].versions.find((v) => v.inUse)?.v, budget: undefined } }) },
        Object.values(d.agentLib).filter((a) => a.id !== 'toolbuilder' || modeOf(ctx.p).tools || s.agent === a.id).map((a) => h('option', { value: a.id, selected: a.id === s.agent }, a.name))),
      h('p', { class: 'small muted' }, lib.role)),

    h('section', { 'aria-labelledby': 'set-ver' }, h('h3', { id: 'set-ver' }, w('pg.set.version'), thisOnly('version')),
      h('div', { class: 'vers', role: 'radiogroup', 'aria-labelledby': 'set-ver' }, lib.versions.map(versionRow))),

    d.live && d.choices ? h('section', null, h('h3', null, 'Who answers'), projectChooser(d, p, 'setup-who', editable), h('p', { class: 'tiny muted' }, `For the whole project. ${untested(d, choiceIn(d, p.id)) ?? ''}`)) : h('section', null, h('h3', null, w('pg.set.model')), h('p', null, MODELS[s.model].name, MODELS[s.model].window ? h('span', { class: 'muted small' }, ` · ${w('pg.set.window', { n: fmtTokens(MODELS[s.model].window) })}`) : null),
      MODELS[s.model].window && h('p', { class: 'tiny muted' }, w('pg.set.price', { i: MODELS[s.model].inPerMTok, o: MODELS[s.model].outPerMTok }))),

    h('section', null, h('h3', null, w('pg.set.instructions')), fold(`ins-${s.agent}-${s.version}`, w('pg.set.openText', { n: s.versionObj.instructions.split('\n').length }), s.versionObj.instructions, { meta: w('pg.tokens', { n: fmtTokens(tok(s.versionObj.instructions)) }) })),

    h('section', null, h('h3', null, w('pg.set.skills'), h('span', { class: 'count' }, String(s.versionObj.skills.length))),
      s.versionObj.skills.map((k) => fold(`sk-${k}`, `${agentSkill(d, k).name} ${agentSkill(d, k).version}`, agentSkill(d, k).text, { meta: w('pg.tokens', { n: fmtTokens(tok(agentSkill(d, k).text)) }) }))),

    h('section', { 'aria-labelledby': 'set-ctx' }, h('h3', { id: 'set-ctx' }, w('pg.set.context'), h('span', { class: 'count' }, w('pg.set.ctxCount', { n: s.context.length, of: items.length })), thisOnly('context')),
      h('p', { class: 'tiny muted' }, w('pg.set.ctxHelp')),
      h('ul', { class: 'ctx-list' }, items.map((c) => h('li', null,
        h('input', { type: 'checkbox', id: `ctx-${c.id}`, checked: s.context.includes(c.id), disabled: !editable || busy,
          onChange: (e) => dispatch('pgSetup', { thread: t.id, patch: { context: e.target.checked ? [...s.context, c.id] : s.context.filter((x) => x !== c.id) } }) }),
        h('div', { class: 'ctx-b' }, h('label', { for: `ctx-${c.id}` }, icon(c.kind === 'note' ? 'doc' : 'file', 's16'), c.name), fold(`ctx-${c.id}`, w('pg.set.view'), c.text, { meta: `${c.size ? `${size(c.size)} · ` : ''}${w('pg.tokens', { n: fmtTokens(tok(c.text)) })}` })))))),

    h('section', null, h('h3', null, w('pg.set.tools'), h('span', { class: 'count' }, String(s.versionObj.tools.length))),
      h('ul', { class: 'tools' }, s.versionObj.tools.map((k) => h('li', null, h('b', null, AGENT_TOOLS[k].name), h('span', { class: 'small muted' }, AGENT_TOOLS[k].what))))),

    h('section', { 'aria-labelledby': 'set-budget' }, h('h3', { id: 'set-budget' }, w('pg.set.budget'), thisOnly('budget')),
      h('div', { class: 'budget-fields' }, budgetField('tokens', w('pg.set.b.tokens'), '1000'), budgetField('usd', w('pg.set.b.usd'), '0.05'), budgetField('toolCalls', w('pg.set.b.calls'), '1')),
      h('p', { class: 'tiny muted' }, w('pg.set.budgetHelp'))),
    busy ? h('p', { class: 'tiny muted' }, w('pg.set.busy')) : null,
    h('p', { class: 'tiny muted' }, w('pg.set.projectOwn')));
}

// ---------- Activity ----------
const KIND_ICON = { read: 'read', toolspec: 'spec', code: 'code', test: 'flask', approval: 'person', patch: 'diff', 'subagent-start': 'agent', 'subagent-end': 'agent', answer: 'chat' };
export function activityTab(ctx, t, { openId }) {
  const { d } = ctx;
  const runs = d.agentRuns.filter((r) => r.thread === t.id && !r.compare).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  if (openId) {
    const run = runs.find((r) => r.events.some((e) => e.id === openId));
    const e = run?.events.find((x) => x.id === openId);
    if (e) return artifactView(ctx, t, run, e);
  }
  const L = liveOfThread(t.id);
  if (!runs.length) return h('div', { class: 'tab-b' }, h('p', { class: 'muted small' }, w('pg.act.none')));
  return h('div', { class: 'tab-b activity' },
    L?.job ? h('div', { class: 'job-bar', role: 'status' }, h('span', null, icon('clock', 's16'), w('pg.act.jobRunning', { step: L.cur?.title ?? '' })), btn(w('pg.cancelJob'), { kind: 'sm', icon: 'stop', id: 'job-cancel', onClick: () => stop(L.run) })) : null,
    h('p', { class: 'tiny muted' }, w('pg.act.lead')),
    runs.map((r) => {
      const q = t.items.find((i) => i.type === 'msg' && i.who !== 'agent' && t.items.find((x) => x.run === r.id)?.replyTo === i.id);
      return h('section', { class: 'act-run', 'aria-label': w('pg.act.runOf', { id: r.id }) },
        h('div', { class: 'act-run-h' }, h('b', { class: 'small' }, q ? `“${q.text.slice(0, 60)}${q.text.length > 60 ? '…' : ''}”` : w('pg.act.run')), h('span', { class: 'tiny muted' }, `${dayTime(r.startedAt)} · ${r.id}`)),
        h('ol', { class: 'tl' }, r.events.map((e) => h('li', null,
          h('button', { type: 'button', class: 'tl-row', 'data-ev': e.id, id: `tl-${e.id}`, onClick: () => ctx.openEvent(e.id) },
            h('span', { class: 'tl-i' }, icon(KIND_ICON[e.kind] ?? 'todo', 's16')),
            h('span', { class: 'tl-t' }, e.title),
            h('span', { class: `st ${stState(e.state)} tl-s` }, icon(stIcon(e.state), 's16'), w(`pg.ev.state.${e.state}`)),
            h('span', { class: 'tl-w tiny muted' }, `${e.by} · ${dayTime(e.at).split(', ').pop()} · ${e.state === 'running' ? w('pg.ev.state.running') : dur(e.ms)}`))))));
    }));
}

function artifactView(ctx, t, run, e) {
  const a = e.artifact ?? {};
  const share = e.state === 'running' ? liveShare(e.id) : null;
  let text = a.text ?? '';
  let note = null;
  if (share != null && a.kind === 'code') {
    const lines = text.split('\n');
    const k = Math.max(1, Math.round(share * lines.length));
    text = lines.slice(0, k).join('\n');
    note = w('pg.ev.writing', { n: k, of: lines.length });
  } else if (share != null && a.kind === 'output') {
    const lines = text.split('\n');
    text = lines.slice(0, Math.max(2, Math.round(share * lines.length))).join('\n');
    note = w('pg.ev.state.running');
  } else if (a.part) note = w('pg.ev.partKept', { n: a.part.kept, of: a.part.of });
  else if (e.state === 'cancelled' || e.state === 'stopped') note = w('pg.ev.cut');
  const body = a.kind === 'diff' ? diffPre(text) : h('pre', { class: `code ${a.kind === 'text' ? 'prose' : ''}`, 'data-live-ev': e.state === 'running' ? e.id : null }, text || w('pg.ev.empty'));
  return h('div', { class: 'tab-b artifact' },
    h('div', { class: 'art-top' },
      h('button', { type: 'button', class: 'link-btn small back-link', id: 'art-back', onClick: () => ctx.openEvent(null) }, icon('back', 's16'), w('pg.act.back')),
      h('span', { class: 'grow' }),
      a.kind !== 'text' ? h('button', { type: 'button', class: 'btn sm', id: 'art-wide', title: w('pg.wideTip'), onClick: () => ctx.openWide(e.id) }, icon('columns', 's16'), w('pg.wide')) : null),
    h('div', { class: 'art-h' },
      h('h3', null, e.title),
      h('div', { class: 'small muted' }, `${e.by} · ${dayTime(e.at)} · ${e.state === 'running' ? w('pg.ev.state.running') : dur(e.ms)} · ${w('pg.tokens', { n: fmtTokens((e.tokensIn ?? 0) + (e.tokensOut ?? 0)) })}`),
      h('div', { class: 'art-s' }, h('span', { class: `st ${stState(e.state)}` }, icon(stIcon(e.state), 's16'), w(`pg.ev.state.${e.state}`)),
        a.simulated || a.kind === 'output' ? h('span', { class: 'tag' }, w('pg.simulatedOut')) : null,
        a.kind === 'code' ? h('span', { class: 'tag plain' }, w('pg.ev.neverRun')) : null,
        e.decidedBy ? h('span', { class: 'small' }, w(e.state === 'approved' ? 'pg.need.byA' : 'pg.need.byD', { name: person(ctx.d, e.decidedBy).name, when: dayTime(e.decidedAt) })) : null)),
    h('div', { class: 'small' }, h('b', null, a.name ?? ''), note ? h('span', { class: 'muted' }, ` · ${note}`) : null),
    body,
    e.kind === 'test' ? laterNote(w('pg.ev.testNote')) : null);
}
// the same thing, wide over the chat and the panel: whole lines with their own sideways scroll; Esc goes back
export function wideView(ctx, t, evId) {
  const run = ctx.d.agentRuns.find((r) => r.events.some((x) => x.id === evId));
  const e = run?.events.find((x) => x.id === evId);
  if (!e) return null;
  const a = e.artifact ?? {};
  const share = e.state === 'running' ? liveShare(e.id) : null;
  let text = a.text ?? '';
  if (share != null && (a.kind === 'code' || a.kind === 'output')) { const ls = text.split('\n'); text = ls.slice(0, Math.max(1, Math.round(share * ls.length))).join('\n'); }
  const body = a.kind === 'diff' ? diffPre(text, 'wide') : h('pre', { class: 'code wide', 'data-live-ev': e.state === 'running' ? e.id : null, tabindex: '0', 'aria-label': a.name }, text);
  return h('section', { class: 'pg-wide', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'wide-t', id: 'pg-wide' },
    h('div', { class: 'wide-h' },
      h('div', { class: 'grow' }, h('h2', { id: 'wide-t', tabindex: '-1' }, a.name ?? e.title), h('div', { class: 'small muted' }, `${e.title} · ${e.by} · ${dayTime(e.at)}`)),
      h('span', { class: `st ${stState(e.state)}` }, icon(stIcon(e.state), 's16'), w(`pg.ev.state.${e.state}`)),
      a.simulated || a.kind === 'output' ? h('span', { class: 'tag' }, w('pg.simulatedOut')) : a.kind === 'code' ? h('span', { class: 'tag plain' }, w('pg.ev.neverRun')) : null,
      h('button', { type: 'button', class: 'btn sm', id: 'wide-close', onClick: () => ctx.closeWide() }, icon('close', 's16'), w('pg.wideClose'))),
    body);
}
const diffPre = (text, extra = '') => h('pre', { class: `code diff ${extra}`, tabindex: extra ? '0' : null }, text.split('\n').map((l) => h('span', { class: l.startsWith('+') ? 'add' : l.startsWith('−') ? 'del' : l.startsWith('~') ? 'chg' : '' }, `${l}\n`)));

// ---------- Run info ----------
export function runTab(ctx, t, { runId }) {
  const { d } = ctx;
  const runs = d.agentRuns.filter((r) => r.thread === t.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (!runs.length) return h('div', { class: 'tab-b' }, h('p', { class: 'muted small' }, w('pg.run.none')));
  const r = runs.find((x) => x.id === runId) ?? runs[0];
  const tt = totals(r);
  const lib = d.agentLib[r.agent];
  const ver = lib.versions.find((v) => v.v === r.version) ?? lib.versions[0];
  const tools = [...new Set(r.events.map((e) => e.tool).filter(Boolean))];
  const kv = (pairs) => h('dl', { class: 'kv' }, pairs.filter(Boolean).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
  const instrT = tok(ver.instructions);
  return h('div', { class: 'tab-b runinfo' },
    h('label', { class: 'small', for: 'run-pick' }, w('pg.run.pick')),
    h('select', { class: 'select', id: 'run-pick', onChange: (e) => ctx.openRun(e.target.value) }, runs.map((x) => h('option', { value: x.id, selected: x.id === r.id }, `${dayTime(x.startedAt)} · ${x.compare ? `${w('pg.run.compare')} ${x.compare} · ` : ''}${x.input.slice(0, 34)}${x.input.length > 34 ? '…' : ''}`))),
    h('div', { class: 'run-id' }, h('code', { id: 'run-id' }, r.id),
      h('button', { type: 'button', class: 'btn sm', id: 'run-copy', onClick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(r.id); b.lastChild.textContent = w('pg.run.copied'); } catch { const sel = getSelection(); const rg = document.createRange(); rg.selectNodeContents(document.getElementById('run-id')); sel.removeAllRanges(); sel.addRange(rg); b.lastChild.textContent = w('pg.run.selected'); } } }, icon('copy', 's16'), h('span', null, w('pg.run.copy'))),
      r.simulated ? h('span', { class: 'tag' }, w('pg.simulated')) : null),
    kv([
      [w('pg.run.state'), h('span', { class: `st ${stState(r.state)}` }, icon(stIcon(r.state), 's16'), w(`pg.ev.state.${r.state}`))],
      r.error ? [w('pg.run.error'), `${r.error.what}. ${r.error.why}`] : null,
      [w('pg.run.agent'), `${r.agentName} ${r.version}`],
      r.source && setOfRun(r.source) ? [w('pg.run.set'), r.source.kept ? setOfRun(r.source) : 'None. The agent came with dotline'] : null,
      r.source?.provider ? ['AI', r.source.provider] : null,
      [w('pg.run.model'), MODELS[r.model].name],
      r.source?.effort ? ['Effort', r.source.effort] : null,
      r.source?.calls?.length ? [`Calls (${r.source.calls.length})`, callsEl(r.source.calls)] : null,
      [w('pg.run.started'), dayTime(r.startedAt)],
      [w('pg.run.time'), r.live ? runUsage(r).time : dur(tt.ms)],
      [w('pg.run.tokens'), r.live ? runUsage(r).tokens : w('pg.run.tokensV', { i: fmtTokens(tt.tokensIn), o: fmtTokens(tt.tokensOut) })],
      [w('pg.run.cost'), r.live ? runUsage(r).cost : h('span', null, costText(tt.costUsd), h('span', { class: 'muted small' }, ` · ${w('pg.run.samplePrice')}`))],
      [w('pg.run.budget'), !r.budget ? '—' : w('pg.run.budgetV', { t: fmtTokens(r.budget.tokens), pct: Math.round((tt.tokens / r.budget.tokens) * 100), usd: r.budget.usd.toFixed(2), calls: tt.calls, max: r.budget.toolCalls })],
    ]),
    r.live ? h('section', null, h('h3', null, 'Where each fault came from'), whenceEl(r)) : null,
    h('section', null, h('h3', null, w('pg.run.in')),
      h('ul', { class: 'in-list small' },
        h('li', null, w('pg.run.inInstr', { v: `${r.agentName} ${r.version}`, n: fmtTokens(instrT) })),
        h('li', null, w('pg.run.inQ', { q: r.input.length > 90 ? `${r.input.slice(0, 90)}…` : r.input })),
        h('li', null, w('pg.run.inHist', { n: r.history })),
        r.context.length ? r.context.map((c) => h('li', null, icon(c.kind === 'note' ? 'doc' : 'file', 's16'), w(c.kind === 'attachment' ? 'pg.run.inAtt' : 'pg.run.inCtx', { name: c.name, n: fmtTokens(c.tokens) }))) : h('li', { class: 'muted' }, w('pg.run.noCtx')))),
    h('section', null, h('h3', null, w('pg.run.tools')), tools.length ? h('p', { class: 'small' }, tools.map((k) => AGENT_TOOLS[k]?.name ?? k).join(', ')) : h('p', { class: 'small muted' }, w('pg.run.noTools'))),
    h('section', null, h('h3', null, w('pg.run.events'), h('span', { class: 'count' }, String(r.events.length))),
      h('table', { class: 'table ev-table' },
        h('thead', null, h('tr', null, h('th', null, w('pg.run.c.ev')), h('th', { class: 'r' }, w('pg.run.c.ms')), h('th', { class: 'r' }, w('pg.run.c.tok')), h('th', { class: 'r' }, w('pg.run.c.cost')))),
        h('tbody', null, r.events.map((e) => h('tr', { class: 'click', onClick: () => ctx.openEvent(e.id) },
          h('td', null, h('button', { type: 'button', class: 'link-btn small', onClick: (ev) => { ev.stopPropagation(); ctx.openEvent(e.id); } }, e.title), h('div', { class: 'tiny muted' }, `${e.by} · ${MODELS[e.model]?.name ?? ''}`)),
          h('td', { class: 'r' }, e.state === 'running' ? '…' : dur(e.ms)),
          h('td', { class: 'r' }, fmtTokens((e.tokensIn ?? 0) + (e.tokensOut ?? 0))),
          h('td', { class: 'r' }, costText(eventCost(e))))))),
      h('p', { class: 'tiny muted' }, w('pg.run.sum', { ms: dur(tt.ms), t: fmtTokens(tt.tokens), c: costText(tt.costUsd) }))));
}
export { costOf };
