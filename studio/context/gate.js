// Apply, and what stands in its way: the person may edit, the proposal is open and came from Propose changes, the draft is still the revision
// it was made on, everything it was made from may still be used, and the draft it makes is no worse in design. Read by the page and by the
// action itself, so a press that goes round the page is refused with the same words.
import { graphOf, canEdit } from '../model.js';
import { revisionOf } from '../testing/pins.js';
import { checkWorkflow } from '../workflow/validate.js';
import { itemOf, storeOf } from '../resources.js';
import { currentOf } from '../brain/versions.js';
import { mayEdit } from '../brain/scope.js';
import { afterOf } from './propose.js';
import { notSendable, whyNot } from './refs.js';
import { w } from '../words.js';

const problems = (d, p) => checkWorkflow(d, p).design.flatMap((c) => c.items).filter((i) => !i.soft).map((i) => i.text);
const no = (key, vars, again = true) => ({ ok: false, key, why: w(`ctx.gate.${key}`, vars), again });

// again: another proposal on today's draft can help
export function applyGate(d, p, it) {
  if (!canEdit(d, p)) return no('role', {}, false);
  if (it.state !== 'open') return no('state', {}, false);
  if (it.mode === 'ask') return no('ask', {}, false);
  if (it.live) return it.live.fill?.state === 'going' ? { ok: false, key: 'going', why: 'The agent is still filling in what this proposal lacks. It can be applied when that has ended.', again: false } : it.live.stale ? { ok: false, key: 'moved', why: it.live.staleWhy ?? 'The draft changed after this proposal was made. Propose again to work from the draft as it is now.', again: true } : it.live.wrong.length ? { ok: false, key: 'design', why: `This proposal leaves steps or inputs that do not hold together, so it cannot be applied. ${it.live.wrong.join(' · ')}`, again: false } : { ok: true }; // the server asks the same again at the press
  const off = notSendable(d, p, (it.uses ?? []).filter((r) => r.kind !== 'node'));
  if (off.length) return no('uses', { why: whyNot(off[0]) });
  if (it.target === 'skill') {
    if (!it.skill.id) return Object.values(storeOf(d, 'skill')).some((x) => x.name === it.skill.name && x.scope?.id === p.id) ? no('skillTaken', { name: it.skill.name }, false) : { ok: true };
    const s = itemOf(d, 'skill', it.skill.id);
    if (!s || !mayEdit(d, s, p).ok) return no('skillRole', { name: it.skill.name }, false);
    if (s.draft) return no('skillBusy', { name: it.skill.name }, false);
    return String(currentOf(s)?.v) === String(it.skill.base) ? { ok: true } : no('skillMoved', { name: it.skill.name, v: it.skill.base, now: currentOf(s)?.v ?? '—' });
  }
  const rev = revisionOf(graphOf(d, p));
  if (it.base !== rev) return it.base ? no('moved', { rev: it.base, now: rev }) : no('noBase');
  const was = problems(d, p), bad = problems({ ...d, graphs: { ...d.graphs, [p.graph]: afterOf(d, p, it) } }, p).filter((x) => !was.includes(x));
  return bad.length ? no('design', { why: bad[0] }, false) : { ok: true };
}
