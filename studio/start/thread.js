// The start of a project: the person's words, the agent's one Simulated answer, and the draft beside it with what is still missing.
// Leave, reload, come back: the same thread and draft are here (kept in the preview's state). This thread is the project's first
// thread of the Agent Playground: what is sent here goes on there, and what is said there shows here.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { stateChip, avatar, btn, laterNote } from '../ui/parts.js';
import { ago, dayTime, size } from '../ui/format.js';
import { dispatch } from '../store.js';
import { url } from '../router.js';
import { projectChooser, whoNotes } from '../live/chooser.js';
import { w } from '../words.js';
import { fillWords } from '../workflow/fill.js';
import { assess, person, canEdit } from '../model.js';
import { messageList, sender } from '../playground/chat.js';
import { liveOfThread, stop as stopRun } from '../playground/engine.js';
import { go } from '../router.js';
import { renderSetup } from './setup.js';
import { inSetup, letSetup } from './leave.js';

export function renderThread(ctx) {
  const { d, p, route } = ctx;
  if (d.live) { // a creation has a page of its own; when it is done Overview opens, and the thread it began with stands in the Playground
    if (p.live.setup) return renderSetup(ctx);
    const made = inSetup(p.id); letSetup(); queueMicrotask(() => go(made ? url.page(route.company, p.id) : url.pg(route.company, p.id, p.thread.id), { replace: true })); return h('div', { class: 'page' });
  }
  const a = assess(d, p);
  const t = p.thread;
  const head = h('div', { class: 'head' },
    h('a', { class: 'icon-btn back', href: url.page(route.company, p.id), 'aria-label': w('thread.toOverview'), title: w('thread.toOverview') }, icon('back')),
    h('div', null, h('h1', { tabindex: '-1' }, p.name), h('p', { class: 'lead small' }, w('thread.lead'))),
    stateChip(a.state, a.fill ? fillWords(a.fill) : null), h('span', { class: 'grow' }),
    h('div', { class: 'actions' }, t?.id ? h('a', { class: 'btn', id: 'start-to-pg', href: url.pg(route.company, p.id, t.id) }, icon('chat', 's16'), w('thread.toPlayground')) : null, h('a', { class: 'btn', href: url.page(route.company, p.id) }, icon('overview', 's16'), w('thread.toOverview'))));
  if (!t) return h('div', { class: 'page' }, head, h('div', { class: 'panel', style: { marginTop: '16px', padding: '18px' } }, h('p', null, w('thread.none'))));

  const editable = canEdit(d, p);
  const msg = (m) => {
    const mine = m.who !== 'agent';
    return h('div', { class: `msg ${mine ? 'me' : 'agent'}` },
      avatar(d, m.who),
      h('div', { class: 'body' },
        h('div', { class: 'meta' }, h('b', null, person(d, m.who).name), h('span', { title: dayTime(m.at) }, ago(m.at)), m.simulated ? h('span', { class: 'tag' }, w('thread.simulated')) : null),
        m.attachment ? h('span', { class: 'att' }, icon('doc', 's16'), `${w('thread.attachment')}: ${m.attachment}`) : null,
        h('div', { class: 'text' }, m.text)));
  };

  // the same thread as in the Agent Playground: its messages, its unsent words, and Send
  const th = t.id ? d.threads?.[t.id] : null;
  const cx = { ...ctx, inputId: 'thread-reply', redraw: () => window.dispatchEvent(new Event('studio:redraw')),
    openEvent: (ev) => go(url.pg(route.company, p.id, th.id, 'activity', ev ?? undefined)), openRun: (r) => go(url.pg(route.company, p.id, th.id, 'run', r)) };
  if (th) Object.assign(cx, sender(cx, th));
  const busy = th && liveOfThread(th.id);
  const kept = h('span', { class: 'tiny muted', 'aria-live': 'polite' }, (th?.draft ?? t.reply) ? w('thread.replyKept') : '');
  const reply = h('div', { class: 'reply' },
    h('label', { for: 'thread-reply', class: 'small', style: { fontWeight: 600 } }, w('thread.replyLabel')),
    h('textarea', { class: 'textarea', id: 'thread-reply', rows: 3, placeholder: w('thread.replyPh'), value: th?.draft ?? t.reply, disabled: !editable,
      onInput: (e) => { dispatch('threadReply', { project: p.id, text: e.target.value }); },
      onKeydown: (e) => { if (th && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); cx.sendText(e.target.value); } } }),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', alignItems: 'center' } }, kept, h('span', { style: { flex: '1' } }),
      th ? projectChooser(d, p, 'thread-who', editable) : null, th && editable ? (busy ? btn(busy.job ? w('pg.cancelJob') : w('pg.stop'), { kind: 'sm', icon: 'stop', id: 'thread-stop', onClick: () => stopRun(busy.run) }) : btn(w('pg.send'), { kind: 'sm primary', icon: 'send', id: 'thread-send', onClick: () => cx.sendText(document.getElementById('thread-reply').value) })) : null),
    th ? whoNotes(d, p, 'thread') : null,
    th ? h('p', { class: 'tiny muted' }, w('thread.replySame')) : laterNote(w('thread.replyCp')));

  const missing = t.missing ?? [];
  const missingRow = (m, i) => {
    const input = h('input', { type: 'file', hidden: true, onChange: (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (m.slot) dispatch('attachFile', { project: p.id, slot: m.slot, name: f.name, size: f.size });
      else dispatch('missingState', { project: p.id, index: i, state: 'attached', file: { name: f.name, size: f.size } });
    } });
    const st = m.state;
    return h('div', { class: 'mf narrow' },
      h('div', null, h('div', { class: 'nm' }, m.name), h('div', { class: 'why' }, st === 'attached' ? `${m.as ?? m.name}${m.size ? ` · ${size(m.size)}` : ''}` : m.why)),
      h('span', { class: `st ${st === 'attached' ? 'ok' : st === 'later' ? 'todo' : 'wait'}` }, icon(st === 'attached' ? 'ok' : st === 'later' ? 'later' : 'wait'), w(st === 'attached' ? 'start.skill.attached' : st === 'later' ? 'start.skill.later' : 'start.skill.notAttached')),
      editable && st !== 'attached' ? h('div', { class: 'actions' },
        m.slot && p.sample?.slot === m.slot ? btn(w('ev.file.sample'), { kind: 'sm', icon: 'attach', onClick: () => dispatch('attachFile', { project: p.id, slot: m.slot, name: p.sample.name, size: p.sample.size }) }) : btn(w('start.skill.add'), { kind: 'sm', icon: 'attach', onClick: () => input.click() }),
        st === 'missing' ? btn(w('start.skill.leave'), { kind: 'sm ghost', onClick: () => dispatch('missingState', { project: p.id, index: i, state: 'later' }) }) : btn(w('start.skill.undoLater'), { kind: 'sm ghost', onClick: () => dispatch('missingState', { project: p.id, index: i, state: 'missing' }) }),
        input) : h('span'));
  };
  const open = missing.filter((m) => m.state !== 'attached').length;

  const draftPanel = h('aside', { class: 'panel', 'aria-labelledby': 'draft-t' },
    h('div', { class: 'panel-h' }, h('h2', { id: 'draft-t' }, w('thread.draft')), h('span', { class: 'grow' }), h('span', { class: 'chip' }, icon('draft'), w('thread.draftState'))),
    h('div', { class: 'panel-b', style: { display: 'grid', gap: '14px' } },
      h('div', { class: 'banner info', style: { display: 'grid', gap: '2px' } }, h('b', { style: { color: 'var(--ink)' } }, `${w('ov.next')}: ${a.next.title}`), h('span', null, a.next.action.kind === 'thread' ? w('thread.nextHere') : a.next.why)),
      h('div', null, h('h3', { class: 'small muted', style: { marginBottom: '4px' } }, w('thread.goal')), h('p', null, p.goal || h('span', { class: 'muted' }, w('chk.goal.todo')))),
      t.skill || t.skillRef ? h('div', null, h('h3', { class: 'small muted', style: { marginBottom: '4px' } }, w('thread.skill')), h('p', { class: 'small' }, t.skillName ?? '')) : null,
      h('div', null, h('h3', { class: 'small muted', style: { marginBottom: '2px' } }, `${w('thread.missing')} · ${open}`),
        missing.length ? h('div', null, missing.map(missingRow)) : h('p', { class: 'small muted' }, w('thread.noMissing'))),
      h('div', null, h('a', { class: 'btn primary', href: url.page(route.company, p.id) }, icon('overview', 's16'), w('thread.toOverview')))));

  return h('div', { class: 'page measure' }, head,
    h('div', { class: 'thread-grid' },
      h('section', { class: 'panel', 'aria-label': w('thread.title') }, h('div', { class: 'panel-h' }, h('h2', null, w('thread.title')), h('span', { class: 'count' }, ago(t.started))), h('div', { class: 'msgs start-msgs' }, th ? messageList(cx, th) : t.messages.map(msg)), reply),
      draftPanel));
}
