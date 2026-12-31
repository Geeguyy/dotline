// The agent as a drawer: the same thread as in the Agent Playground, at the right of the Overview (and of the later pages that
// name the agent), with the page still there. "Open in Playground" goes to the same thread at the message that was in view.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { url, go, parse, withPanel } from '../router.js';
import { w } from '../words.js';
import { data, dispatch, ui } from '../store.js';
import { liveOfThread } from './engine.js';
import { stepInView } from '../context/talk.js';
import { toast } from '../ui/overlays.js';
import { messageList, composer, sender } from './chat.js';
import { threadsOf, newThread, stateMark, threadState, startPrompts, openThreadMenu, aboutStrip } from './page.js';
import { effectiveSetup } from './rows.js';

const follow = {}, place = {}; // where each thread is read, kept across redraws (memory only)
// the thread the drawer opens: the one last opened in this project, else the newest, else a new one
export function drawerThread(d, p) {
  const all = threadsOf(d, p.id);
  const last = ui().pg?.last?.[p.id];
  return all.find((t) => t.id === last)?.id ?? all[0]?.id ?? newThread(p);
}

export function agentDrawer(ctx, id) {
  const d = data();
  const { p, route } = ctx;
  const here = d.threads[id], t = here && here.project === p.id && !here.deleted ? here : data().threads[drawerThread(d, p)]; // an address of a thread that is not here opens the one there is
  const s = effectiveSetup(d, p, t);
  const cx = {
    ...ctx, d, inputId: 'ad-input', about: stepInView(d, p, route), afterSend: () => { follow[t.id] = true; },
    redraw: () => window.dispatchEvent(new Event('studio:redraw')),
    openEvent: (ev) => go(url.pg(route.company, p.id, t.id, 'activity', ev ?? undefined)),
    openRun: (r) => go(url.pg(route.company, p.id, t.id, 'run', r)),
  };
  Object.assign(cx, sender(cx, t));
  const msgs = messageList(cx, t);
  // the message at the top of what the drawer shows, so the Playground opens at the same place
  const toPlayground = (e) => {
    e.preventDefault();
    const box = document.querySelector('.ad-msgs');
    let at = null;
    if (box) { const top = box.getBoundingClientRect().top; at = [...box.querySelectorAll('[data-msg], [data-item]')].find((el) => el.getBoundingClientRect().bottom > top + 8); }
    const mid = at?.dataset.msg ?? at?.dataset.item;
    go(mid ? url.pg(route.company, p.id, t.id, 'msg', mid) : url.pg(route.company, p.id, t.id));
  };
  const body = h('div', { class: 'agent-drawer' },
    h('div', { class: 'ad-bar small' }, h('button', { type: 'button', class: 'btn sm', id: 'ad-threads', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => openThreadMenu(cx, e.currentTarget, threadsOf(d, p.id), t, (to) => ctx.open({ kind: 'agent', id: to })) }, icon('threads', 's16'), w('pg.threads'), h('span', { class: 'count' }, String(threadsOf(d, p.id).length))), stateMark(threadState(d, t)), d.live ? null : h('span', { class: 'muted ad-agent' }, `${s.agentName} ${s.version}`), h('span', { class: 'grow' }),
      h('a', { class: 'btn sm', id: 'ad-open', href: url.pg(route.company, p.id, t.id), onClick: toPlayground }, icon('chat', 's16'), w('pg.openInPg'))),
    aboutStrip(cx, t),
    h('div', { class: 'ad-msgs' }, msgs.length ? msgs : h('div', { class: 'pg-empty' }, h('p', { class: 'ink2' }, w('pg.newEmpty')),
      h('ul', { class: 'prompts' }, startPrompts(d, p).map((x, i) => h('li', null, h('button', { type: 'button', class: 'prompt', id: `ad-prompt-${i}`, onClick: () => cx.sendText(x, { as: 'ask' }) }, icon('chat', 's16'), h('span', null, x))))))),
    h('div', { class: 'ad-compose' }, composer(cx, t, { id: 'ad-input', compact: true })));
  // the newest is in view when the panel opens and after a message is sent; a person who reads further up stays there
  queueMicrotask(() => { const b = document.querySelector('.ad-msgs'); if (!b) return; b.scrollTop = follow[t.id] ?? true ? b.scrollHeight : place[t.id]; b.addEventListener('scroll', () => { place[t.id] = b.scrollTop; follow[t.id] = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }, { passive: true }); });
  return { kind: [icon('chat', 's16'), w('pg.drawerKind')], title: t.title, body: [body], wide: true };
}

/** a page hands words to the agent (Fix with Agent): the panel opens over it and the words are sent like any others */
export function tellAgent({ project, about = null, words }) {
  const d = data(), p = d.projects[project]; if (!p || !words) return; const id = drawerThread(d, p), at = parse(), here = at.project === project && !['playground', 'start'].includes(at.page), busy = liveOfThread(id);
  if (busy) { dispatch('ctxCompose', { thread: id, text: words }); toast(w('tk.busy')); }
  go(at.project === project && at.page === 'playground' ? url.pg(p.company, project, id) : withPanel(here ? at : { company: p.company, project, page: 'overview' }, { kind: 'agent', id }));
  follow[id] = true; if (!busy) sender({ inputId: 'ad-input', about: about ? { id: about } : null }, data().threads[id]).tell(words, about);
}
window.addEventListener('studio:tell-agent', (e) => tellAgent(e.detail ?? {}));
