// What stands in the composer of a thread, kept with the thread, so every door opens on the same words, references and intent.
import { pinRef, pinRefs } from './refs.js';
import { applyGate } from './gate.js';
import { blankSkill } from '../skills/skill.js';
import * as V from '../brain/versions.js';
import { w } from '../words.js';

const now = () => new Date().toISOString();
const no = (why) => ({ error: why, label: '', undo: false });
const log = (d, project, text, id) => { d.seq += 1; d.activity.push({ id: `act-${d.seq}`, project, at: now(), who: d.me, kind: 'change', text, ref: { kind: 'skill', id } }); return `act-${d.seq}`; };
// after Apply or Undo the steps of the composer stand at the draft as it is now
export function restStep(d, t, p) { if (t.refs) t.refs = t.refs.map((r) => (r.kind === 'node' ? pinRef(d, p, { kind: 'node', id: r.id }) : r)); }

// auto: what a message wants is read from its words (intent.js). The others are a choice for one message
export const INTENTS = ['auto', 'ask', 'propose', 'test'];
export const intentOf = (t) => (INTENTS.includes(t?.intent) ? t.intent : 'auto');

export const ctxActions = {
  // only what is given changes. refs: the whole new list; a reference without a version is pinned here
  ctxCompose(d, { thread, intent, refs, task, text }) {
    const t = d.threads[thread], p = d.projects[t?.project];
    if (!t || !p) return { error: 'gone', label: '', undo: false };
    if (INTENTS.includes(intent)) t.intent = intent;
    if (refs) t.refs = pinRefs(d, p, refs);
    if (task !== undefined) { t.task = task; if (task) t.intent = 'propose'; }
    if (text !== undefined) { t.draft = text; if (p.thread?.id === thread) p.thread.reply = text; }
    return { label: '', undo: false };
  },
  // a proposal that another one, on today's draft, takes the place of
  ctxOutdate(d, { thread, item }) {
    const it = d.threads[thread]?.items.find((i) => i.id === item);
    if (it?.state === 'open') it.state = 'outdated';
    return { label: '', undo: false };
  },
  // a proposed Skill put in the library as a draft: it can be used by nothing until a person approves it there
  ctxSkillDraft(d, { thread, item }) {
    const t = d.threads[thread], it = t?.items.find((i) => i.id === item), p = d.projects[t?.project];
    if (!it || it.target !== 'skill') return no(w('ctx.gate.state'));
    const gate = applyGate(d, p, it);
    if (!gate.ok) return no(gate.why);
    const at = now(), s = it.skill;
    if (s.id) {
      const next = V.edit(d.skills[s.id], s.content, { by: d.me, at });
      if (next.error) return no(w(next.error));
      d.skills[s.id] = next;
    } else {
      const made = blankSkill({ name: s.name, project: p.id, by: d.me, taken: Object.keys(d.skills) }, at);
      d.skills[made.id] = { ...made, draft: { ...made.draft, content: s.content } };
      it.madeId = made.id;
    }
    Object.assign(it, { state: 'applied', appliedBy: d.me, appliedAt: at });
    it.actId = log(d, p.id, w('ctx.act.skill', { name: s.name }), it.madeId ?? s.id);
    return { label: w('ctx.undo.skill', { name: s.name }), inverse: { type: 'ctxSkillUndraft', payload: { thread, item } } };
  },
  ctxSkillUndraft(d, { thread, item }) {
    const it = d.threads[thread]?.items.find((i) => i.id === item), id = it?.madeId ?? it?.skill?.id, sk = d.skills[id];
    if (it?.state !== 'applied') return { same: true, label: '', undo: false };
    if (!sk?.draft || sk.draft.content !== it.skill.content) return no(w('ctx.gate.undoSkill'));
    if (it.madeId) delete d.skills[id]; else d.skills[id] = V.discard(sk);
    d.activity = d.activity.filter((a) => a.id !== it.actId);
    Object.assign(it, { state: 'open', undoneBy: d.me, undoneAt: now(), madeId: null, actId: null, appliedAt: null, appliedBy: null });
    return { label: w('ctx.undo.skill', { name: it.skill.name }), undo: false };
  },
};
