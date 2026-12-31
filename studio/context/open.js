// The one way any page opens the agent. intent: auto, and ask as well (the words say what is wanted) · propose (a draft to review) · test (goes to Testing with what is pinned).
// refs: what stands in the composer, e.g. { kind: 'node', id } or { kind: 'brain', id, version }; without a version it gets the one of now.
// { kind: 'brain', id: '*' } is every approved note of the project. thread: one of this project, else the one last open. place: 'drawer', or
// 'page' for the Agent Playground. It is the same thread, with the same words, references and intent, whichever door opened it.
import { data, dispatch, ui, setUi } from '../store.js';
import { drawerThread } from '../playground/drawer.js';
import { url, go } from '../router.js';
import { pinRefs } from './refs.js';
import { graphOf } from '../model.js';
import { revisionOf } from '../testing/pins.js';

export function openAgent(ctx, { intent = 'auto', refs = [], thread = null, anchor = null, place = 'drawer' } = {}) {
  const { p, route } = ctx, given = thread && data().threads[thread];
  if (intent === 'test') { openTest(ctx, { refs, thread }); return null; }
  const id = given && given.project === p.id && !given.deleted ? thread : drawerThread(data(), p);
  dispatch('ctxCompose', { thread: id, intent: intent === 'ask' ? 'auto' : intent, ...(refs.length ? { refs, task: null } : {}) });
  setUi({ pg: { ...ui().pg, last: { ...(ui().pg?.last ?? {}), [p.id]: id } } }, { silent: true });
  if (place === 'page' || route.page === 'playground') go(url.pg(route.company, p.id, id));
  else ctx.open({ kind: 'agent', id }, anchor ?? undefined);
  if (refs.length) setTimeout(() => (document.getElementById('ad-input') ?? document.getElementById('pg-input'))?.focus({ preventScroll: true }), 80);
  return id;
}

// Test: Testing & evaluation, with the steps and the draft's revision pinned. Nothing is run by it.
export function openTest(ctx, { refs = [], thread = null, words = '' } = {}) {
  const { p, route } = ctx, d = data(), at = new Date().toISOString();
  const pin = { refs: pinRefs(d, p, refs), rev: revisionOf(graphOf(d, p)), thread, words, at };
  if (thread && d.threads[thread]?.project === p.id) dispatch('pgItem', { thread, item: { id: `it-${Date.now().toString(36)}`, type: 'test', at, who: d.me, refs: pin.refs, rev: pin.rev, words } });
  setUi({ testPin: { ...(ui().testPin ?? {}), [p.id]: pin } }, { silent: true });
  go(url.page(route.company, p.id, 'testing'));
}
