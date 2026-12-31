// The thread itself, used three times: the Playground page, the agent drawer (Overview and the later pages) and the start page.
// A person's message, the agent's answer with what it did under it, a step that needs the person (Approve / Decline), a proposed
// change to the draft (context/proposal.js), and the composer (context/composer.js). Streaming words are drawn from engine.js; everything else from the store.
import '../words.engineering.js';
import { toast } from '../ui/overlays.js';
import { quote } from '../brain/search.js';
import { bare } from '../brain/propose.js';
import { noteCard } from '../live/noteCard.js';
import { sourceEl, stateMark } from '../brain/parts.js';
import { coverageEl } from '../workflow/coverage.js';
import { h, fill } from '../ui/dom.js';
import { factsOf } from '../resources.js';
import { icon } from '../ui/icons.js';
import { avatar, btn, aiBtn, laterNote } from '../ui/parts.js';
import { ago, dayTime, size, dur } from '../ui/format.js';
import { dispatch, data } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { traceLine } from '../live/thread.js';
import { person, canEdit, firstOf } from '../model.js';
import { totals } from './rows.js';
import { send, liveText, liveOfThread, liveShare, isLive } from './engine.js';
import { chipLinks, testItem } from '../context/chips.js';
import { composer } from '../context/composer.js';
import { proposalBlock } from '../context/proposal.js';
import { intentOf } from '../context/actions.js';
import { asRows, isMarkdown, progressOf, questionsOf, answersText } from '../context/talk.js';
import { readIntent } from '../context/intent.js';
import { parse } from '../brain/markdown.js';
import { markdownView } from '../brain/view.js';
import { inScope } from '../brain/scope.js';
import { openTest } from '../context/open.js';
import { notSendable, refresh } from '../context/refs.js';
/** what came from the person's own program over MCP is named by it, never as work of the Architect */
const outsideOf = (m) => (m.live?.via ? w('ru.proposal', { via: m.live.via }) : null);

const showEarlier = new Set(); // message ids whose earlier version is unfolded (memory only)
const openSteps = new Set();   // runs whose list of actions is unfolded after they ended
const editing = {};            // thread id → { id, text } while the last message is edited
const money = (x) => (x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
export const fmtTokens = (n) => (n == null ? '—' : n.toLocaleString('en'));
export const costText = money;

// ⟦f:id⟧ in an answer is a fact of the project, kept from an earlier message: it is drawn with a link to that message
export function richText(text, { d, p, route }) {
  const out = [];
  const re = /⟦(?:f:([\w-]+)|a:([\w-]+):(\d+))⟧/g;
  let at = 0;
  let m;
  const clean = String(text ?? '').replace(/⟦[^⟧]*$/, '');
  while ((m = re.exec(clean))) {
    if (m.index > at) out.push(clean.slice(at, m.index));
    if (m[2]) { const e = brainCite({ d, p, route }, m[2], Number(m[3])); if (e) out.push(e); at = re.lastIndex; continue; }
    const f = factsOf(d, p.id).find((x) => x.id === m[1]);
    if (f) {
      out.push(h('span', { class: 'fact' }, f.text, ' ',
        h('a', { class: 'fact-src', href: url.pg(route.company, p.id, f.thread, 'msg', f.msg), title: w('pg.factTip', { when: dayTime(f.at) }) },
          icon('link', 's16'), w('pg.factFrom', { who: f.by === d.me ? w('pg.your') : firstOf(person(d, f.by).name), when: ago(f.at), thread: d.threads[f.thread]?.title ?? '' }))));
    }
    at = re.lastIndex;
  }
  if (at < clean.length) out.push(clean.slice(at));
  return out;
}

// ⟦a:ASK-id:n⟧ is a passage of Project Brain, read again from the version it was found in: an old answer keeps its words and says what changed
function brainCite({ d, p, route }, id, n) {
  const hit = d.asks?.find((x) => x.id === id && x.project === p.id)?.result.hits[n], q = hit && quote(d, p, hit);
  if (!q) return h('span', { class: 'muted' }, w('br.state.restricted'));
  return h('span', { class: 'fact', 'data-cite': `${hit.id}@${hit.version}` }, `“${q.text}” `,
    h('a', { class: 'fact-src', href: url.item(route.company, p.id, { kind: hit.kind, id: hit.id, version: hit.version }, { line: hit.line }) }, icon('brain', 's16'), w('pg.brain.cite', { name: q.name, v: q.version })),
    h('span', { class: 'small muted' }, ' ', w('res.f.source'), ': ', sourceEl({ d, p, route }, q.source, { short: true })), q.now !== 'approved' ? [' ', stateMark(q.now)] : null, q.newer ? h('span', { class: 'small wait' }, ` ${w('br.newerIs', { v: q.newer })}`) : null);
}

// what a message says can become a note: on demand, over the message or by the keyboard. The press asks the agent, whose answer brings the card (live/noteCard.js)
const toolsOf = (ctx, m) => (ctx.d.live && !m.passing && !m.live?.note && m.state !== 'pending' && canEdit(ctx.d, ctx.p) && bare(m.text) ? h('span', { class: 'tk-tools', role: 'group', 'aria-label': w('nt.tools') }, h('button', { type: 'button', class: 'icon-btn sm', id: `keep-${m.id}`, 'aria-label': w('nt.ask'), title: w('nt.ask'), onClick: () => ctx.remember(m) }, icon('brain', 's16'))) : null);

// the actions of one run, as lines that open their thing in Activity
function stepsOf(ctx, run, { live }) {
  const evs = run.events.filter((e) => e.kind !== 'answer');
  if (!evs.length) return null;
  const line = (e) => {
    const share = e.state === 'running' ? liveShare(e.id) : null;
    const lines = e.artifact?.text ? e.artifact.text.split('\n').length : 0;
    const progress = share != null && e.artifact?.kind === 'code' ? w('pg.ev.writing', { n: Math.max(1, Math.round(share * lines)), of: lines }) : null;
    return h('li', null, h('button', { type: 'button', class: `step-line ${e.state}`, 'data-ev': e.id, onClick: () => ctx.openEvent(e.id) },
      h('span', { class: `st ${stState(e.state)}` }, icon(stIcon(e.state), 's16'), h('span', { class: 'sr' }, w(`pg.ev.state.${e.state}`))),
      h('span', { class: 't' }, e.title),
      h('span', { class: 'r' }, progress ?? (e.state === 'running' ? w('pg.ev.state.running') : e.state === 'waiting' ? w('pg.ev.state.waiting') : dur(e.ms)))));
  };
  const open = live || openSteps.has(run.id);
  const head = live ? null : h('button', { type: 'button', class: 'link-btn small steps-toggle', 'aria-expanded': open ? 'true' : 'false', onClick: () => { if (open) openSteps.delete(run.id); else openSteps.add(run.id); ctx.redraw(); } },
    icon(open ? 'chevDown' : 'chevRight', 's16'), w(evs.length === 1 ? 'pg.actions1' : 'pg.actions', { n: evs.length, used: summary(evs) }));
  return h('div', { class: 'steps' }, head, open ? h('ol', { class: 'step-list', 'aria-label': w('pg.actionsOf') }, evs.map(line)) : null);
}
const summary = (evs) => {
  const reads = evs.filter((e) => e.kind === 'read').length;
  const made = evs.filter((e) => ['toolspec', 'code', 'patch'].includes(e.kind)).length;
  const tests = evs.filter((e) => e.kind === 'test').length;
  return [reads ? w('pg.sum.read', { n: reads }) : null, made ? w('pg.sum.made', { n: made }) : null, tests ? w('pg.sum.tests', { n: tests }) : null].filter(Boolean).join(' · ');
};
export const stState = (s) => ({ done: 'ok', running: 'wait', waiting: 'wait', approved: 'ok', declined: 'todo', failed: 'block', stopped: 'todo', cancelled: 'todo' }[s] ?? 'todo');
export const stIcon = (s) => ({ done: 'ok', running: 'clock', waiting: 'wait', approved: 'ok', declined: 'block', failed: 'fail', stopped: 'stop', cancelled: 'stop' }[s] ?? 'todo');

// the draft the Architect made from the Skill: how many steps, which rule is carried where, and the way to the canvas
function draftBlock(ctx) {
  const { d, p, route } = ctx, g = d.graphs[p.graph];
  return h('div', { class: 'cov-msg' }, h('p', { class: 'small muted' }, `${w('cov.simulated')} · ${w('ov.graph.count', { n: g.nodes.length })}`), coverageEl(ctx),
    h('div', null, h('a', { class: 'btn sm', id: 'cov-open', href: url.wf(route.company, p.id) }, icon('workflow', 's16'), w('cov.open'))));
}
// ---------- the live talk: what is on its way, an answer, a question, a round of tests ----------
const openDetails = new Set(); // messages and proposals whose Details stand open (memory only)
/** Details, closed until somebody opens them; a redraw leaves them as they are */
export const detailsEl = (id, ...kids) => { const xs = kids.flat(3).filter(Boolean); return xs.length ? h('details', { class: 'tk-details', id: `det-${id}`, open: openDetails.has(id), onToggle: (e) => { openDetails[e.target.open ? 'add' : 'delete'](id); } }, h('summary', { class: 'small', id: `det-s-${id}` }, w('tk.details')), h('div', { class: 'tk-details-b' }, xs)) : null; };
const progressRows = (d, pid) => progressOf(d.doing?.[pid], d.projects[pid]?.live?.setup).map((x) => h('li', { class: x.state, 'data-doing': x.key }, h('span', { class: 'tk-dot', 'aria-hidden': 'true' }, x.state === 'done' ? icon('check', 's16') : null), h('span', null, x.text)));
/** an animated sign at once, and beneath it what the server says it does */
export const pendingEl = (d, pid) => h('div', { class: 'tk-wait' }, h('span', { class: 'tk-pulse', role: 'img', 'aria-label': w('tk.working') }, h('i'), h('i'), h('i')), h('ol', { class: 'tk-doing small', role: 'status', 'aria-live': 'polite', 'data-project': pid }, progressRows(d, pid)));
// only these lines are drawn again while the work goes on: nothing that is typed, open or in view moves
window.addEventListener('studio:doing', (e) => {
  for (const ol of document.querySelectorAll('.tk-doing')) { if (ol.dataset.project !== e.detail.project) continue; const box = ol.closest('.pg-msgs, .ad-msgs'), low = box && box.scrollHeight - box.scrollTop - box.clientHeight < 60, rows = progressRows(data(), e.detail.project); if (rows.map((x) => x.className + x.textContent).join() === [...ol.children].map((x) => x.className + x.textContent).join()) continue; fill(ol, rows); if (low) box.scrollTop = box.scrollHeight; }
});
/** words of an answer: as they are, or as Markdown where they are written as it. No HTML of an answer is ever read as HTML */
export function answerText(ctx, text) {
  const { d, p, route } = ctx; if (!isMarkdown(text)) return h('div', { class: 'text' }, text);
  return h('div', { class: 'text tk-md' }, markdownView(parse(asRows(text)), { notes: inScope(d, p), href: (id) => url.item(route.company, p.id, { kind: 'brain', id }), level: 4, say: { missing: w('br.link.missing'), restricted: w('br.link.restricted'), picture: w('br.link.picture') } }));
}
const answers = {}; // message id → what is written under each of its questions (memory only)
/** the questions of the Architect, answered in one go: an option is one press, own words are always possible */
export function questionsEl(ctx, m, { open, send: tell }) {
  const { lead, qs } = questionsOf(m.text), said = (answers[m.id] ??= {});
  const press = () => { const text = answersText(qs, qs.map((_, i) => said[i])); if (!text) { toast(w('tk.q.empty')); document.getElementById(`q-${m.id}-0`)?.focus(); return; } delete answers[m.id]; tell(text); };
  return h('section', { class: `tk-q ${open ? 'open' : ''}`, 'data-kind': 'question', 'aria-labelledby': `q-t-${m.id}` },
    lead ? h('p', null, lead) : null,
    h('div', { class: 'tk-kind small', id: `q-t-${m.id}` }, icon('help', 's16'), open ? w(qs.length === 1 ? 'tk.q.one' : 'tk.q.many', { n: qs.length }) : w('tk.q.kind')),
    h('ol', { class: qs.length === 1 ? 'one' : '' }, qs.map((x, i) => { const id = `q-${m.id}-${i}`, set = (v) => { said[i] = v; const el = document.getElementById(id); if (el) { el.value = v; el.focus({ preventScroll: true }); } for (const b of document.querySelectorAll(`[data-q="${id}"]`)) b.setAttribute('aria-pressed', b.textContent === v ? 'true' : 'false'); };
      return h('li', null, h('label', { for: open ? id : null }, x.q), !open ? null : [
        x.options.length ? h('div', { class: 'tk-opts' }, x.options.map((o) => h('button', { type: 'button', class: 'btn sm', 'data-q': id, 'aria-pressed': said[i] === o ? 'true' : 'false', onClick: () => set(o) }, o))) : null,
        h('textarea', { class: 'textarea', id, rows: 1, placeholder: w('tk.q.own'), value: said[i] ?? '', onInput: (e) => { said[i] = e.target.value; }, onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const next = document.getElementById(`q-${m.id}-${i + 1}`); if (next) next.focus(); else press(); } } })]); })),
    open ? h('div', { class: 'actions' }, btn(w(qs.length === 1 ? 'tk.q.sendOne' : 'tk.q.send'), { kind: 'sm primary', icon: 'send', id: `q-send-${m.id}`, onClick: press })) : null);
}
/** what came of the round, as soon as it is over: the server's line of its beginning is of that moment */
const roundSays = ({ p }, m) => { const r = m.live.test && p.live?.tests?.find((x) => x.id === m.live.test); return r?.state === 'waiting' ? [] : r?.state === 'done' ? h('div', { class: 'text' }, w(r.right === r.of ? 'tk.roundAll' : 'tk.roundSome', { a: r.right, b: r.of })) : null; };
/** a round of tests that the talk began. One that waits for a person is an approval of what a run gave: another thing than Apply, and it is read before it is decided */
function roundEl(ctx, m) {
  const { p, route } = ctx, r = p.live?.tests?.find((x) => x.id === m.live.test), href = url.page(route.company, p.id, 'testing', `run/${m.live.test}`);
  if (r?.state === 'waiting') return h('section', { class: 'tk-approve', 'data-kind': 'approval' }, h('div', { class: 'tk-kind small' }, icon('approve', 's16'), w('ra.kind')), h('h3', null, w('ra.title')), h('p', { class: 'small ink2' }, w('ra.why')), h('div', { class: 'actions' }, h('a', { class: 'btn sm primary', id: `round-${m.id}`, href }, w('ra.open'))));
  return h('div', { class: 'actions' }, h('a', { class: 'btn sm', id: `round-${m.id}`, href }, icon('flask', 's16'), w('tk.round')));
}
export const errorEl = (err, onRetry) => h('div', { class: `msg-err ${err.kind}`, role: 'alert' }, h('div', { class: 'e-what' }, icon('warn', 's16'), h('b', null, err.what)), h('div', { class: 'e-why' }, err.why), h('div', { class: 'e-todo' }, err.todo), onRetry ? h('div', null, btn(w('tk.retry'), { kind: 'sm', icon: 'reset', id: 'tk-retry', onClick: onRetry })) : null);
/** an answer of the live app: who, when, the words; which run and model answered stands under Details */
function liveMsg(ctx, m, t) {
  const { d, p } = ctx, run = d.agentRuns.find((r) => r.id === m.run), busy = !!liveOfThread(t.id), pending = m.state === 'pending', asks = m.live.asks === true, open = asks && !busy && canEdit(d, p) && t.items.at(-1)?.id === m.id, last = t.items.findLast((i) => i.type === 'msg')?.id === m.id, own = t.items.some((i) => i.type === 'proposal' && i.id !== m.id && m.id === `${i.id}-said`);
  return h('article', { class: `msg agent ${m.state}`, 'data-msg': m.id, id: `msg-${m.id}`, 'aria-busy': pending ? 'true' : 'false', tabindex: '-1' }, avatar(d, 'agent'),
    h('div', { class: 'body' },
      h('div', { class: 'meta' }, h('b', null, outsideOf(m) ?? w('tk.architect')), h('span', { title: dayTime(m.at) }, ago(m.at)), m.simulated ? h('span', { class: 'tag', title: w('truth.badgeTip') }, w('pg.simulated')) : null, toolsOf(ctx, m)),
      pending ? pendingEl(d, p.id) : asks ? questionsEl(ctx, m, { open, send: (text) => send({ thread: t.id, text, mode: 'auto' }) }) : roundSays(ctx, m) ?? (m.text ? answerText(ctx, m.text) : null),
      m.live.test ? roundEl(ctx, m) : null, noteCard(ctx, m),
      m.error ? errorEl(m.error, last && !busy && canEdit(d, p) ? () => ctx.retry(m.replyTo) : null) : null,
      // the words of a proposal and its card have one Details between them: the card's
      pending || own ? null : detailsEl(m.id, traceLine(m.live), run ? h('div', null, h('button', { type: 'button', class: 'btn sm', onClick: () => ctx.openRun(run.id) }, w('pg.runInfo'))) : null)));
}
function agentMsg(ctx, m, t) {
  const { d, p } = ctx; if (d.live && m.live) return liveMsg(ctx, m, t);
  const run = d.agentRuns.find((r) => r.id === m.run);
  const streaming = m.state === 'streaming' && isLive(m.run);
  const text = streaming ? liveText(m.id) ?? m.text : m.text;
  const tt = run ? totals(run) : null;
  const err = m.error ?? (m.state === 'failed' ? run?.error : null);
  const ask = m.ask && !t.items.some((i) => i.type === 'msg' && i.answers === m.id) ? m.ask : null;
  const by = outsideOf(m) ?? (run ? `${run.agentName} ${run.version}` : person(d, 'agent').name);
  return h('article', { class: `msg agent ${m.state}`, 'data-msg': m.id, id: `msg-${m.id}`, 'aria-busy': streaming ? 'true' : 'false', tabindex: '-1' },
    avatar(d, 'agent'),
    h('div', { class: 'body' },
      h('div', { class: 'meta' }, h('b', null, by), h('span', { title: dayTime(m.at) }, ago(m.at)), m.simulated ? h('span', { class: 'tag', title: w('truth.badgeTip') }, w('pg.simulated')) : null, modeTag(m)),
      run ? stepsOf(ctx, run, { live: streaming }) : null,
      text || !streaming ? h('div', { class: 'text' }, richText(text, ctx)) : null,
      m.coverage ? draftBlock(ctx) : null,
      m.offer && !streaming && canEdit(d, p) ? h('div', { class: 'offer' }, aiBtn(w('ctx.offer'), { kind: 'sm', id: `offer-${m.id}`, disabled: !!liveOfThread(t.id), onClick: () => ctx.propose(m.offer) }), h('span', { class: 'small muted' }, w('ctx.offerWhy'))) : null,
      m.suggest ? h('div', { class: 'suggest' }, m.suggest.map((s) => h('button', { type: 'button', class: 'link-btn', onClick: () => ctx.fill(s) }, s))) : null,
      ask ? h('div', { class: 'ask', role: 'group', 'aria-label': w('pg.asks') },
        h('div', { class: 'ask-q' }, icon('help', 's16'), h('b', null, ask.q)),
        h('div', { class: 'ask-o' }, ask.options.map((o) => btn(o, { kind: 'sm', onClick: () => ctx.sendText(o) }))),
        h('div', { class: 'tiny muted' }, w('pg.askHint'))) : null,
      err ? h('div', { class: `msg-err ${err.kind}`, role: err.kind === 'budget' || err.kind === 'tool' ? 'alert' : null },
        h('div', { class: 'e-what' }, icon(err.kind === 'budget' || err.kind === 'tool' ? 'warn' : 'stop', 's16'), h('b', null, err.what)),
        h('div', { class: 'e-why' }, err.why), h('div', { class: 'e-todo' }, err.todo),
        !liveOfThread(t.id) && canEdit(d, p) && !t.items.some((i) => i.retryOf === m.replyTo && i.at > m.at) ? h('div', null, btn(w('pg.tryAgain'), { kind: 'sm', icon: 'reset', onClick: () => ctx.retry(m.replyTo ?? m.retryOf) })) : null) : null,
      m.live ? traceLine(m.live) : null,
      run && !streaming ? h('div', { class: 'foot' },
        run.live ? null : h('span', { title: w('pg.timeTip') }, icon('clock', 's16'), dur(tt.ms)),
        run.live ? null : h('span', { title: w('pg.tokensTip', { i: fmtTokens(tt.tokensIn), o: fmtTokens(tt.tokensOut) }) }, w('pg.tokens', { n: fmtTokens(tt.tokens) })),
        run.live ? null : h('span', { title: w('pg.costTip') }, money(tt.costUsd)),
        h('button', { type: 'button', class: 'btn sm', onClick: () => ctx.openRun(run.id) }, w('pg.runInfo'))) : null));
}

function myMsg(ctx, m, t, last) {
  const { d, p } = ctx;
  const ed = editing[t.id]?.id === m.id ? editing[t.id] : null;
  const earlier = m.edits ? t.items.find((i) => i.id === m.edits) : null;
  const earlierAnswer = earlier ? t.items.filter((i) => i.replyTo === earlier.id) : [];
  const att = (m.attachments ?? []).map((a) => h('span', { class: 'att' }, icon('doc', 's16'), `${a.name}${a.size ? ` · ${size(a.size)}` : ''}`));
  return h('article', { class: 'msg me', 'data-msg': m.id, id: `msg-${m.id}`, tabindex: '-1' },
    avatar(d, m.who),
    h('div', { class: 'body' },
      h('div', { class: 'meta' }, h('b', null, person(d, m.who).name), h('span', { title: dayTime(m.at) }, ago(m.at)), m.edits ? h('span', { class: 'tag plain' }, w('pg.edited')) : null, d.live ? null : modeTag(m), ed ? null : toolsOf(ctx, m)),
      att.length ? h('div', { class: 'atts' }, att) : null,
      ed ? h('div', { class: 'edit-box' },
        h('label', { class: 'sr', for: `edit-${m.id}` }, w('pg.editLabel')),
        h('textarea', { class: 'textarea', id: `edit-${m.id}`, rows: 3, value: ed.text, onInput: (e) => { ed.text = e.target.value; }, onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ctx.sendEdit(m.id, ed.text); } if (e.key === 'Escape') { e.stopPropagation(); delete editing[t.id]; ctx.redraw(); } } }),
        h('div', { class: 'actions' }, btn(w('pg.editSend'), { kind: 'sm primary', icon: 'send', onClick: () => ctx.sendEdit(m.id, ed.text) }), btn(w('shell.cancel'), { kind: 'sm ghost', onClick: () => { delete editing[t.id]; ctx.redraw(); } })))
        : h('div', { class: 'text' }, m.text),
      chipLinks(ctx, m.refs),
      ed ? null : h('div', { class: 'msg-tools' }, last && !d.live && canEdit(d, p) && !liveOfThread(t.id) ? h('button', { type: 'button', class: 'link-btn small', id: `edit-btn-${m.id}`, onClick: () => { editing[t.id] = { id: m.id, text: m.text }; ctx.redraw(); requestAnimationFrame(() => document.getElementById(`edit-${m.id}`)?.focus()); } }, icon('draft', 's16'), w('pg.edit')) : null),
      earlier ? h('div', { class: 'earlier' },
        h('button', { type: 'button', class: 'link-btn small', 'aria-expanded': showEarlier.has(m.id) ? 'true' : 'false', onClick: () => { if (showEarlier.has(m.id)) showEarlier.delete(m.id); else showEarlier.add(m.id); ctx.redraw(); } },
          icon(showEarlier.has(m.id) ? 'chevDown' : 'chevRight', 's16'), w('pg.earlier')),
        showEarlier.has(m.id) ? h('div', { class: 'earlier-b' }, myMsgPlain(d, earlier), earlierAnswer.map((a) => agentMsg(ctx, a, t))) : null) : null));
}
const myMsgPlain = (d, m) => h('div', { class: 'msg me old' }, avatar(d, m.who), h('div', { class: 'body' }, h('div', { class: 'meta' }, h('b', null, person(d, m.who).name), h('span', null, ago(m.at))), h('div', { class: 'text' }, m.text)));

// what the agent was allowed to do for this message, kept with it
const modeTag = (m) => (m.mode ? h('span', { class: 'mode-tag', 'data-mode': m.mode }, w(`ctx.said.${m.mode}`)) : null);

function needBlock(ctx, it, t) {
  const { d, p } = ctx;
  const open = it.state === 'open';
  const decided = it.state === 'approved' || it.state === 'declined';
  return h('section', { class: `need ${it.state}`, 'data-item': it.id, id: `item-${it.id}`, 'aria-labelledby': `need-t-${it.id}`, tabindex: '-1' },
    h('div', { class: 'need-h' }, h('span', { class: `st ${open ? 'wait' : it.state === 'approved' ? 'ok' : 'todo'}` }, icon(open ? 'wait' : it.state === 'approved' ? 'approve' : 'block', 's16'), w(open ? 'pg.need.open' : `pg.need.${it.state}`)),
      h('h3', { id: `need-t-${it.id}` }, it.title)),
    h('p', { class: 'small ink2' }, it.detail),
    open && canEdit(d, p) ? h('div', { class: 'actions' },
      btn(w('pg.approve'), { kind: 'sm primary', icon: 'check', id: `approve-${it.id}`, onClick: () => dispatch('pgDecide', { thread: t.id, item: it.id, decision: 'approved' }) }),
      btn(w('pg.decline'), { kind: 'sm', id: `decline-${it.id}`, onClick: () => dispatch('pgDecide', { thread: t.id, item: it.id, decision: 'declined' }) }),
      h('span', { class: 'tiny muted' }, w('pg.need.cp'))) : null,
    decided ? h('p', { class: 'small decided' }, w(it.state === 'approved' ? 'pg.need.byA' : 'pg.need.byD', { name: person(d, it.decidedBy).name, when: dayTime(it.decidedAt) }), ' ', it.state === 'approved' ? h('span', { class: 'muted' }, w('pg.need.notReg')) : null) : null);
}

// an answer that was waited for comes with a short fade, once: a page drawn again in the middle of it goes on where it was
const FADE = 180, waited = new Map(), born = new Map(); // thread → what stood in it while it waited; item → when it came
export function cameNow(t, now = performance.now()) {
  if (t.items.some((i) => i.state === 'pending')) waited.set(t.id, new Set(t.items.filter((i) => !i.passing).map((i) => i.id)));
  else if (waited.has(t.id)) { const had = waited.get(t.id); waited.delete(t.id); for (const i of t.items) if (!had.has(i.id) && (i.type !== 'msg' || i.who === 'agent')) born.set(i.id, now); }
  for (const [id, at] of born) if (now - at >= FADE) born.delete(id);
  return new Map([...born].map(([id, at]) => [id, now - at]));
}
const fading = (el, age) => { if (age != null && el) { el.classList.add('tk-in'); el.style.animationDelay = `${-Math.round(age)}ms`; } return el; };

// the list of a thread: messages in order, replaced versions folded under the new one
export function messageList(ctx, t) {
  const shown = t.items.filter((i) => !i.superseded);
  const lastMine = [...shown].reverse().find((i) => i.type === 'msg' && i.who !== 'agent');
  const came = ctx.d.live ? cameNow(t) : new Map(), draw = (i) => {
    if (i.type === 'need') return needBlock(ctx, i, t);
    if (i.type === 'proposal') return proposalBlock(ctx, i, t);
    if (i.type === 'test') return testItem(ctx, i);
    if (i.who === 'agent') return agentMsg(ctx, i, t);
    return myMsg(ctx, i, t, i === lastMine);
  };
  return shown.map((i) => fading(draw(i), came.get(i.id)));
}

// What a view needs to send. sendText answers the open question when there is one; empty words are not sent.
export function sender(ctx, t) {
  // the start page has its own plain field: what is written there is a question
  const composed = ['pg-input', 'ad-input'].includes(ctx.inputId ?? 'pg-input');
  return {
    // as: a press that says its own intent (a suggested question is asked, whatever the composer stands at)
    sendText(text, { as = null } = {}) {
      const words = String(text ?? '').trim(), now = data(), tt = now.threads[t.id], files = tt?.attach ?? [];
      // the server reads what words want by itself; the preview reads it here, and what is not sure is a question
      const read = readIntent(words, as ?? (composed ? intentOf(tt) : 'auto')), mode = now.live ? as ?? (composed ? intentOf(tt) : 'auto') : read.intent === 'auto' ? 'ask' : read.intent, refs = composed && !as ? tt?.refs ?? [] : [];
      if (now.live) { if (!words && mode !== 'test') { toast(w('pg.empty')); document.getElementById(ctx.inputId ?? 'pg-input')?.focus(); return; } if (notSendable(now, now.projects[tt.project], refs).length) return; send({ thread: t.id, text: words || '/test', mode, refs, about: as ? null : ctx.about?.id ?? null }); ctx.afterSend?.(); return; }
      if (mode === 'test') { dispatch('ctxCompose', { thread: t.id, text: '' }); openTest(ctx, { refs, thread: t.id, words: read.words }); return; }
      if (!words && !files.length) { toast(w('pg.empty')); document.getElementById(ctx.inputId ?? 'pg-input')?.focus(); return; }
      if (notSendable(now, now.projects[tt.project], refs).length) return;
      send({ thread: t.id, text: read.words || w('pg.filesOnly'), attachments: files, mode, refs, task: mode === 'propose' && composed ? tt?.task ?? null : null });
      ctx.afterSend?.();
    },
    /** words of a page, about a step: what they want is read from them */
    tell(text, about) { send({ thread: t.id, text, mode: data().live ? 'auto' : 'ask', ...(data().live ? { about } : { refs: about ? refresh(data(), data().projects[t.project], [{ kind: 'node', id: about }]).refs : [] }) }); ctx.afterSend?.(); },
    propose(offer) {
      const now = data(), refs = refresh(now, now.projects[t.project], offer.refs).refs;
      dispatch('ctxCompose', { thread: t.id, intent: 'propose' });
      send({ thread: t.id, text: offer.text, mode: 'propose', refs, task: offer.task });
      ctx.afterSend?.();
    },
    sendEdit(msgId, text) {
      const words = String(text ?? '').trim();
      if (!words) return;
      delete editing[t.id];
      send({ thread: t.id, text: words, editOf: msgId });
      ctx.afterSend?.();
    },
    /** a message to keep: asked, never written by the press */
    remember(m, text = '') { send({ thread: t.id, text: text || w('nt.ask'), mode: 'ask', of: m.id }); ctx.afterSend?.(); },
    retry(msgId) { if (msgId) send({ thread: t.id, retry: msgId }); },
    fill(s) { const el = document.getElementById(ctx.inputId ?? 'pg-input'); if (el) { el.value = s; el.dispatchEvent(new Event('input')); el.focus(); } },
  };
}

export function goThread(route, p, id, tab, tabId) { go(url.pg(route.company, p.id, id, tab, tabId)); }
export { laterNote, fill, composer };
