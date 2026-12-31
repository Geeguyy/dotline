// Run rows and thread items of the Agent Playground. A run row holds every event that happened, each with its time, its duration,
// the tokens it read and wrote and the model that did it; every total on screen (tokens, cost, time) is summed from these events.
// Used by the seed (fixtures/threads.js) and by the live engine, so a seeded run and a live one have the same shape.
import { costOf, MODELS } from '../fixtures/agents.js';
import { contextItems } from './script.js';
import { modeOf } from '../mode.js';
import { TOOL_LINE, CLIENT_LINE } from '../fixtures/agents.js';

export const SIMULATED = true;

// the setup a thread runs with: its own changes over the project's own
export function projectSetup(d, p) {
  const own = d.projectSetup?.[p.id] ?? {};
  const lib = d.agentLib[own.agent ?? 'architect'];
  const inUse = lib.versions.find((v) => v.inUse) ?? lib.versions.find((v) => v.state === 'approved') ?? lib.versions[0];
  const version = own.version ?? inUse.v;
  const vo = lib.versions.find((v) => v.v === version) ?? inUse;
  return { agent: lib.id, version: vo.v, budget: { ...(own.budget ?? vo.budget) }, context: own.context ?? contextItems(d, p).map((c) => c.id) };
}
export function effectiveSetup(d, p, th) {
  const base = projectSetup(d, p);
  const mine = th?.setup ?? {};
  const agent = mine.agent ?? base.agent;
  const lib = d.agentLib[agent];
  const version = mine.version ?? (agent === base.agent ? base.version : (lib.versions.find((v) => v.inUse) ?? lib.versions[0]).v);
  const full = lib.versions.find((v) => v.v === version);
  // Build Workflow has no Tool Builder: the agent's version stands, without that permission and its skill
  const vo = modeOf(p).tools ? full : { ...full, tools: full.tools.filter((t) => t !== 'start_tool_builder'), skills: full.skills.filter((k) => k !== 'tool-spec-writing'), instructions: full.instructions.replace(TOOL_LINE, CLIENT_LINE) };
  const all = contextItems(d, p).map((c) => c.id);
  const context = (mine.context ?? base.context).filter((id) => all.includes(id));
  return {
    agent, agentName: lib.name, version: vo.v, versionObj: vo, model: vo.model, modelName: MODELS[vo.model].name,
    budget: { ...(mine.budget ?? (mine.version && mine.version !== base.version ? vo.budget : base.budget)) }, context,
    differs: diffOf(base, { agent, version: vo.v, budget: mine.budget ?? null, context: mine.context ?? null }),
    base,
  };
}
// which parts of a thread's setup differ from the project's own (agent, version, budget, context)
function diffOf(base, mine) {
  const out = [];
  if (mine.agent !== base.agent) out.push('agent');
  if (mine.version !== base.version) out.push('version');
  if (mine.budget && JSON.stringify(mine.budget) !== JSON.stringify(base.budget)) out.push('budget');
  if (mine.context && [...mine.context].sort().join() !== [...base.context].sort().join()) out.push('context');
  return out;
}

export function newRun(d, { id, th, p, setup, plan, at }) {
  return {
    id, thread: th.id, project: p.id, agent: setup.agent, agentName: setup.agentName, version: setup.version, model: setup.model,
    input: plan.input, intent: plan.intent, context: plan.context, history: plan.history, promptTokens: plan.promptTokens,
    budget: { ...setup.budget }, startedAt: at, endedAt: null, state: 'running', ...(plan.mode ? { mode: plan.mode, refs: plan.refs } : {}), error: null, events: [], simulated: SIMULATED,
  };
}

// one event row from a step of the plan
export function eventOf(step, { id, at, setup }) {
  const model = step.agent === 'toolbuilder' ? 'builder-m' : setup.model;
  return {
    id, kind: step.kind, title: step.title, at, ms: step.ms, state: 'done', tool: step.tool ?? null,
    by: step.agent === 'toolbuilder' ? 'Tool Builder 1.4' : `${setup.agentName} ${setup.version}`,
    model, tokensIn: step.tokensIn ?? 0, tokensOut: step.tokensOut ?? 0, artifact: step.artifact,
  };
}
export function answerEvent(step, text, { id, at, setup, ms }) {
  return { id, kind: 'answer', title: 'Wrote the answer', at, ms, state: 'done', tool: null, by: `${setup.agentName} ${setup.version}`, model: setup.model, tokensIn: step.tokensIn ?? 0, tokensOut: Math.max(1, Math.ceil(text.length / 3.5)), artifact: { kind: 'text', name: 'answer', text } };
}

// totals of a run, summed from its events every time they are asked
export function totals(run) {
  const evs = run?.events ?? [];
  const tokensIn = evs.reduce((s, e) => s + (e.tokensIn ?? 0), 0);
  const tokensOut = evs.reduce((s, e) => s + (e.tokensOut ?? 0), 0);
  const costUsd = Math.round(evs.reduce((s, e) => s + costOf(e.model, e.tokensIn ?? 0, e.tokensOut ?? 0), 0) * 1e6) / 1e6;
  const ms = evs.reduce((s, e) => s + (e.ms ?? 0), 0);
  const calls = evs.filter((e) => e.tool).length;
  return { tokensIn, tokensOut, tokens: tokensIn + tokensOut, costUsd, ms, calls };
}
export const eventCost = (e) => costOf(e.model, e.tokensIn ?? 0, e.tokensOut ?? 0);

// The whole run at once, for the seed: every step happens, times counted forward from `at`.
// Returns { run, items } where items are what the thread shows after the person's message.
export function materialize(d, { th, p, setup, plan, runId, msgId, at, nextId, answeredBy }) {
  const run = newRun(d, { id: runId, th, p, setup, plan, at });
  let t = Date.parse(at);
  let text = '';
  const items = [];
  let suggest = null;
  let ask = null;
  for (const step of plan.steps) {
    const iso = new Date(t).toISOString();
    if (step.type === 'event') { run.events.push(eventOf(step, { id: nextId('ev'), at: iso, setup })); t += step.ms; }
    else if (step.type === 'text') {
      const part = step.cut != null ? step.text.slice(0, step.cut) : step.text;
      const ms = Math.round(part.length * 12);
      run.events.push(answerEvent(step, part, { id: nextId('ev'), at: iso, setup, ms }));
      text += (text ? '\n' : '') + part; t += ms;
    } else if (step.type === 'suggest') suggest = step.items;
    else if (step.type === 'ask') ask = step.ask;
    else if (step.type === 'proposal') items.push({ id: nextId('it'), type: 'proposal', at: iso, run: runId, ...structuredClone(step.proposal), proposalId: step.proposal.id, state: 'open' });
    else if (step.type === 'need') items.push({ id: nextId('it'), type: 'need', at: iso, run: runId, ...step.need, state: 'open' });
  }
  const waiting = items.some((i) => i.type === 'need' && i.state === 'open');
  run.state = plan.fail ? 'failed' : waiting ? 'waiting' : 'done';
  run.error = plan.fail ? { ...plan.fail } : null;
  run.endedAt = waiting ? null : new Date(t).toISOString();
  if (waiting) { const ap = [...run.events].reverse().find((e) => e.kind === 'approval'); if (ap) ap.state = 'waiting'; }
  const msg = { id: msgId, type: 'msg', who: 'agent', at, text, run: runId, state: plan.fail ? 'failed' : 'done', simulated: true, suggest, ask, answeredBy: answeredBy ?? null };
  return { run, items: [msg, ...items] };
}
