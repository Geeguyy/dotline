// Plays a planned run out over time: each event starts, runs for its time and ends; the answer comes in parts; a step that
// needs the person stops the run until they press. Stop (an answer) and Cancel (a tool job) end it at once and keep what came.
// The words that are streaming live here in memory and on screen; they are written to the run row at every event and every
// second, so a reload keeps what had come (and the run is marked stopped, see recover()).
import { data, dispatch, writeSilent } from '../store.js';
import { w } from '../words.js';
import { planRun, tok } from './script.js';
import { effectiveSetup, newRun, eventOf, answerEvent } from './rows.js';
import { notSendable, whyNot, refresh } from '../context/refs.js';

const live = new Map(); // run id → state of a run that is playing
const listeners = new Set();
let ticker = null;
let n = 0;
const uid = (k) => `${k}-${Date.now().toString(36)}${(++n).toString(36)}`;
const now = () => new Date().toISOString();

export const isLive = (runId) => live.has(runId);
export const liveRuns = () => [...live.values()];
export const liveOfThread = (threadId) => [...live.values()].find((L) => L.thread === threadId) ?? null;
export const liveText = (msgId) => [...live.values()].find((L) => L.msg === msgId)?.text ?? null;
// how far a running event has come, 0…1 (the code being written shows that share of its lines)
export function liveShare(evId) {
  for (const L of live.values()) if (L.cur?.id === evId) return Math.min(1, (Date.now() - L.cur.t0) / Math.max(1, L.cur.ms));
  return null;
}
export function onLive(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify(kind, L) { for (const fn of [...listeners]) { try { fn(kind, L); } catch { /* a view that is gone */ } } }
function tick() {
  if (ticker || !live.size) return;
  ticker = setInterval(() => { if (!live.size) { clearInterval(ticker); ticker = null; return; } for (const L of live.values()) notify('tick', L); }, 140);
}

// messages the agent sees as history: what is shown in the thread, not the replaced versions
export const historyOf = (t) => t.items.filter((i) => i.type === 'msg' && !i.superseded && i.state !== 'streaming');
// the question the agent asked last, if the person has not answered it yet
export function openAsk(t) {
  const shown = t.items.filter((i) => i.type === 'msg' && !i.superseded);
  const last = shown.at(-1);
  return last?.who === 'agent' && last.ask ? last : null;
}

// Send words (and files) to the agent of a thread. editOf: the person's message this one replaces. retry: the message to answer again.
// mode: 'ask' or 'propose', and refs, what the message was given; an edited or repeated one keeps its own, at today's draft
export function send({ thread, text, attachments = [], editOf = null, retry = null, mode = 'ask', refs = [], task = null }) {
  const d = data();
  const t = d.threads[thread];
  const p = d.projects[t.project];
  if (liveOfThread(thread)) return null;
  const setup = effectiveSetup(d, p, t);
  const history = historyOf(t).filter((m) => m.id !== editOf && m.id !== retry);
  const ask = retry ? null : openAsk(t);
  const words = retry ? t.items.find((i) => i.id === retry)?.text ?? text : text;
  const files = retry ? t.items.find((i) => i.id === retry)?.attachments ?? [] : attachments;
  const old = t.items.find((i) => i.id === (retry ?? editOf));
  const again = old ? refresh(d, p, old.refs) : { refs, left: [] };
  if (old) { mode = old.mode ?? 'ask'; task = old.task ?? null; }
  if (notSendable(d, p, again.refs).length) return null;
  const answering = ask && mode === 'ask' && !again.refs.length && !/[?？]\s*$|^\s*\/[a-z]/i.test(words) ? ask : null; // a question or a command is not the answer it waits for
  const plan = planRun(d, { p, thread: t, text: words, setup, history, answering: answering?.ask ?? null, attachments: files, mode, refs: again.refs, task, unread: again.left.map(whyNot) });
  const at = now();
  const runId = `run_${uid('r').slice(2)}`;
  const user = retry ? null : { id: uid('m'), who: d.me, at, text: words, attachments: files.map(({ name, size, kind }) => ({ name, size, kind })), answers: answering?.id ?? null, mode, refs: again.refs, ...(task ? { task } : {}) };
  const agent = { id: uid('m'), who: 'agent', at, text: '', state: 'streaming', run: runId, simulated: true, retryOf: retry ?? null, mode, refs: again.refs };
  const run = newRun(d, { id: runId, th: t, p, setup, plan, at });
  if (retry) {
    dispatch('pgItem', { thread, item: { ...agent, type: 'msg', replyTo: retry } });
    dispatch('pgRunsAdd', { runs: [run] });
  } else {
    if (dispatch('pgSend', { thread, user, agent, run, editOf })?.error) return null;
  }
  if (plan.asked) dispatch('brKeepAsk', { project: p.id, result: plan.asked, thread, msg: agent.id });
  play({ runId, thread, msg: agent.id, plan, setup });
  return runId;
}

function play({ runId, thread, msg, plan, setup }) {
  const L = { run: runId, thread, msg, plan, setup, text: '', i: 0, cur: null, timers: [], stopped: false, suggest: null, ask: null, offer: null, job: plan.steps.some((s) => s.kind === 'subagent-start'), waiting: false, lastSave: Date.now() };
  live.set(runId, L);
  notify('start', L);
  tick();
  const later = (ms, fn) => L.timers.push(setTimeout(fn, ms));

  function next() {
    if (L.stopped) return;
    const s = plan.steps[L.i++];
    if (!s) return end();
    if (s.type === 'event') {
      const ev = { ...eventOf(s, { id: uid('ev'), at: now(), setup }), state: 'running' };
      L.cur = { id: ev.id, t0: Date.now(), ms: s.ms, title: s.title, kind: s.kind };
      dispatch('pgEvent', { run: runId, ev });
      notify('event', L);
      later(s.ms, () => {
        if (L.stopped) return;
        const waits = s.kind === 'approval';
        dispatch('pgEventEnd', { run: runId, ev: ev.id, patch: { state: waits ? 'waiting' : 'done' } });
        if (!waits) L.done = [...(L.done ?? []), { kind: s.kind, title: s.title, name: s.artifact?.name }];
        L.cur = null;
        next();
      });
      return;
    }
    if (s.type === 'text') {
      const full = s.cut != null ? s.text.slice(0, s.cut) : s.text;
      const ev = { ...answerEvent(s, '', { id: uid('ev'), at: now(), setup, ms: 0 }), state: 'running' };
      dispatch('pgEvent', { run: runId, ev });
      const before = L.text ? `${L.text}\n` : '';
      const t0 = Date.now();
      L.cur = { id: ev.id, t0, ms: full.length * 12, kind: 'answer', title: ev.title, answer: true, before, full, tokensIn: ev.tokensIn };
      let k = 0;
      const step = () => {
        if (L.stopped) return;
        // a few characters at a time, to the end of a word when one is near
        k = Math.min(full.length, k + 3 + Math.floor(Math.random() * 5));
        const sp = full.indexOf(' ', k);
        if (sp > 0 && sp - k < 4) k = sp;
        L.text = before + full.slice(0, k);
        notify('text', L);
        if (Date.now() - L.lastSave > 1000) { L.lastSave = Date.now(); writeSilent((d) => { const m = d.threads[thread]?.items.find((i) => i.id === msg); if (m) m.text = L.text; }); }
        if (k < full.length) { later(45, step); return; }
        dispatch('pgEventEnd', { run: runId, ev: ev.id, patch: { state: 'done', ms: Date.now() - t0, tokensOut: tok(full), artifact: { kind: 'text', name: 'answer', text: full } } });
        writeSilent((d) => { const m = d.threads[thread]?.items.find((i) => i.id === msg); if (m) m.text = L.text; });
        L.cur = null;
        next();
      };
      later(120, step);
      return;
    }
    if (s.type === 'suggest') { L.suggest = s.items; return next(); }
    if (s.type === 'ask') { L.ask = s.ask; return next(); }
    if (s.type === 'offer') { L.offer = s.offer; return next(); }
    if (s.type === 'proposal' || s.type === 'need') {
      const base = s.type === 'proposal' ? { ...structuredClone(s.proposal), proposalId: s.proposal.id } : { ...s.need };
      dispatch('pgItem', { thread, item: { ...base, id: uid('it'), type: s.type, at: now(), run: runId, state: 'open' } }); // an ID of its own, so the same change proposed again is another one
      if (s.type === 'need') L.waiting = true;
      return next();
    }
    next();
  }

  function end() {
    live.delete(runId);
    const state = plan.fail ? 'failed' : L.waiting ? 'waiting' : 'done';
    dispatch('pgEnd', { thread, run: runId, msg, state, error: plan.fail ? { ...plan.fail } : null, text: L.text, suggest: L.suggest, ask: L.ask, offer: L.offer });
    notify('end', L);
  }
  next();
}

// The same words again, made on today's draft; the old proposal stays in the thread and says that it is out of date
export function proposeAgain(thread, item) {
  const d = data(), t = d.threads[thread], p = d.projects[t.project], from = item.from;
  if (!from || liveOfThread(thread)) return null;
  const now = refresh(d, p, from.refs);
  dispatch('ctxOutdate', { thread, item: item.id });
  return send({ thread, text: from.text, mode: 'propose', refs: now.refs, task: from.task });
}

// Stop an answer, or cancel a tool job. Whatever was written, read or made so far is kept and listed.
export function stop(runId) {
  const L = live.get(runId);
  if (!L) return;
  L.stopped = true;
  for (const t of L.timers) clearTimeout(t);
  live.delete(runId);
  const how = L.job ? 'cancelled' : 'stopped';
  if (L.cur) {
    const patch = { state: how };
    if (L.cur.answer) { const part = L.text.slice(L.cur.before.length); Object.assign(patch, { ms: Date.now() - L.cur.t0, tokensOut: tok(part), artifact: { kind: 'text', name: 'answer (part)', text: part } }); }
    else {
      patch.ms = Date.now() - L.cur.t0;
      // code being written when the job was cancelled: only the lines written so far are kept
      const ev = data().agentRuns.find((r) => r.id === runId)?.events.find((e) => e.id === L.cur.id);
      if (ev?.artifact?.kind === 'code') {
        const lines = ev.artifact.text.split('\n');
        const k = Math.max(1, Math.round(Math.min(1, (Date.now() - L.cur.t0) / L.cur.ms) * lines.length));
        patch.artifact = { ...ev.artifact, text: lines.slice(0, k).join('\n'), part: { of: lines.length, kept: k } };
        patch.tokensOut = tok(patch.artifact.text);
        L.partial = w('pg.partFile', { name: ev.artifact.name, n: k, of: lines.length });
      }
    }
    dispatch('pgEventEnd', { run: runId, ev: L.cur.id, patch });
  }
  const kept = [...(L.done ?? []).filter((x) => ['toolspec', 'code', 'test'].includes(x.kind)).map((x) => x.name), L.partial].filter(Boolean);
  const error = how === 'cancelled'
    ? { kind: 'cancelled', what: w('pg.cancelled'), why: w('pg.cancelledWhy', { step: L.cur?.title ?? w('pg.lastStep') }), todo: kept.length ? w('pg.cancelledKept', { files: kept.join(', ') }) : w('pg.cancelledNone') }
    : { kind: 'stopped', what: w('pg.stopped'), why: w('pg.stoppedWhy'), todo: w('pg.tryAgainTodo') };
  dispatch('pgEnd', { thread: L.thread, run: runId, msg: L.msg, state: how, error, text: L.text, suggest: null, ask: null });
  notify('end', L);
}

// A run that was playing when the page was left cannot go on: it is marked stopped and keeps what was written.
export function recover() {
  const runs = (data().agentRuns ?? []).filter((r) => r.state === 'running' && !live.has(r.id)).map((r) => r.id);
  if (runs.length) dispatch('pgInterrupted', { runs });
}

// The whole answer a plan gives, as one text: its words, what failed, what it would propose or ask. Compare puts two side by side.
export function planAnswer(plan) {
  let out = '';
  for (const s of plan.steps) {
    if (s.type === 'text') out += (out ? '\n' : '') + (s.cut != null ? s.text.slice(0, s.cut) : s.text);
    if (s.type === 'suggest') out += `\n${s.items.join(' · ')}`;
    if (s.type === 'proposal') out += `\n\n${w('pg.cmp.proposal', { title: s.proposal.title })}`;
    if (s.type === 'need') out += `\n\n${w('pg.cmp.need', { title: s.need.title })}`;
  }
  if (plan.fail) out += `${out ? '\n' : ''}${plan.fail.what}`;
  return out;
}
// Of the questions this preview knows, the ones whose answers differ between two setups of a thread (worked out, nothing stored)
export function differingQuestions(thread, sides, questions) {
  const d = data();
  const t = d.threads[thread];
  const p = d.projects[t.project];
  const history = historyOf(t);
  const seen = new Set(); // two questions that get the same answer are offered once
  return questions.filter((q) => {
    const [a, b] = sides.map((side) => planAnswer(planRun(d, { p, thread: t, text: q, setup: effectiveSetup(d, p, { ...t, setup: side }), history })));
    if (a === b || seen.has(a)) return false;
    seen.add(a);
    return true;
  });
}

// Compare: two setups answer the same words at once. Each answer is a run row of its own (marked compare), shown side by side.
export function compareRuns({ thread, text, sides }) {
  const d = data();
  const t = d.threads[thread];
  const p = d.projects[t.project];
  const history = historyOf(t);
  return sides.map((side, k) => {
    const setup = effectiveSetup(d, p, { ...t, setup: side });
    const plan = planRun(d, { p, thread: t, text, setup, history });
    const at = now();
    const run = newRun(d, { id: `run_${uid('c').slice(2)}`, th: t, p, setup, plan, at });
    run.compare = k === 0 ? 'A' : 'B';
    let ts = Date.parse(at);
    for (const s of plan.steps) {
      if (s.type === 'event') { run.events.push(eventOf(s, { id: uid('ev'), at: new Date(ts).toISOString(), setup })); ts += s.ms; }
      if (s.type === 'text') { const part = s.cut != null ? s.text.slice(0, s.cut) : s.text; run.events.push(answerEvent(s, part, { id: uid('ev'), at: new Date(ts).toISOString(), setup, ms: part.length * 12 })); ts += part.length * 12; }
    }
    const out = planAnswer({ ...plan, fail: null });
    run.state = plan.fail ? 'failed' : 'done';
    run.error = plan.fail ? { ...plan.fail } : null;
    run.endedAt = new Date(ts).toISOString();
    run.answer = out;
    return run;
  });
}
