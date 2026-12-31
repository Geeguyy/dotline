// The live app has no player of planned answers: words go to the server, and the thread shows what it says. Same names as the preview's engine, so the pages are the same.
import { data, dispatch, isBusy } from '../store.js';
import { toast } from '../ui/overlays.js';
import '../words.remember.js';
import { w } from '../words.js';
import { answererOf } from '../live/chooser.js';

export const isLive = () => false, liveRuns = () => [], liveText = () => null, liveShare = () => null, onLive = () => () => {}, openAsk = () => null, planAnswer = () => '', differingQuestions = () => [], recover = () => {};
export const liveOfThread = (id) => { const t = data().threads[id]; return t && isBusy(t.project) ? { thread: id, run: null, job: false } : null; };
export const historyOf = (t) => t.items.filter((i) => i.type === 'msg');
export const stop = () => toast('An answer cannot be stopped once it was asked. It is kept in the thread when it comes.');
export const compareRuns = () => dispatch('pgCompare');
/** one message, through the one door of the talk: what it wants is read from its words, unless the person chose. The step beside it goes along */
export function send({ thread, text, editOf = null, retry = null, mode = 'auto', refs = [], about = null, of = null }) {
  const d = data(), t = d.threads[thread], p = d.projects[t.project];
  if (isBusy(p.id)) return null;
  if (editOf && editOf !== 'now-me') { toast('A sent message stays as it is. Write a new one.'); return null; }
  // the first order of an empty project goes to the server also when nobody can answer: it asks nobody, and keeps the words with the reason
  const first = !d.graphs[p.graph].nodes.length && mode !== 'ask', who = answererOf(d, p.id); if (!who.ready && !first) { if (!t.draft?.trim() && !retry) dispatch('ctxCompose', { thread, text }); toast(who.why); return null; } // the words wait in the composer
  if (retry) { dispatch('retry', { project: p.id }); return null; }
  // a step goes as what the message is about; a message, a note or a Skill as what it points at. Every approved note goes along anyway
  const step = refs.find((r) => r.kind === 'node'), rest = refs.filter((r) => r !== step && r.id !== '*'); if (rest.some((r) => !['msg', 'brain', 'skill'].includes(r.kind))) { toast(w('nt.noFile')); return null; } if (rest.length > 1) { toast(w('nt.two')); return null; }
  const at = rest[0]?.kind === 'msg' ? rest[0].id : rest[0] ? `${rest[0].kind}:${rest[0].id}` : of;
  dispatch('talk', { project: p.id, words: text, about: step?.id ?? about, of: at, intent: mode });
  return null;
}
export const proposeAgain = (thread, item) => { const words = item.live?.asked ?? data().threads[thread].items.findLast((i) => i.type === 'msg' && i.who !== 'agent')?.text; send({ thread, text: words, mode: 'propose' }); };
