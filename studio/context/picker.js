// The one context picker, without its look: what the typed words ask for, and the rows that answer. @ finds a step, a note, a Skill or a file;
// /brain and /skill are the same picker, filtered; /ask, /propose and /test say what the message is; /save-to-brain starts that action. No DOM here.
import { graphOf } from '../model.js';
import { revisionOf } from '../testing/pins.js';
import { inScope, restrictedIn, mayEdit } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { shortTitle } from './talk.js';
import { ALL_NOTES, messagesOf, scopeText, sourceText, sameRef } from './refs.js';
import { w } from '../words.js';
import '../words.talk.js';

export const COMMANDS = ['ask', 'propose', 'test', 'brain', 'skill', 'save-to-brain'];
export const SAYS_INTENT = ['ask', 'propose', 'test'];
// the @ or / the caret stands in: { kind: any · brain · skill · command, q, from, to }, or null
export function triggerAt(text, caret = text.length) {
  const before = text.slice(0, caret);
  let m = /(^|\s)\/(brain|skill)(?:[ \t]+([^\n]{0,60}))?$/i.exec(before);
  if (m) return { kind: m[2].toLowerCase(), q: (m[3] ?? '').trim(), from: m.index + m[1].length, to: caret };
  m = /(^|\s)\/([a-z-]{0,20})$/i.exec(before);
  if (m) return { kind: 'command', q: m[2].toLowerCase(), from: m.index + m[1].length, to: caret };
  m = /(^|\s)@([^\n@]{0,60})$/.exec(before);
  if (m) return { kind: 'any', q: m[2].trim(), from: m.index + m[1].length, to: caret };
  return null;
}
// the text without the @ or / words, and where the caret goes
export function without(text, trig, put = '') {
  const a = text.slice(0, trig.from), b = text.slice(trig.to);
  const gap = !put && /\s$/.test(a) && /^\s/.test(b) ? b.slice(1) : b;
  return { text: a + put + gap, caret: a.length + put.length };
}

const PER = 5; // rows of each kind while every kind is shown
export function rowsFor(d, p, trig, { taken = [], keep = null } = {}) {
  if (!trig) return [];
  const parts = trig.q.toLowerCase().split(/\s+/).filter(Boolean);
  const met = (...texts) => { const all = texts.join(' ').toLowerCase(); return parts.every((x) => all.includes(x)); };
  if (trig.kind === 'command') return COMMANDS.filter((c) => c.startsWith(trig.q)).map((c) => {
    const off = c === 'save-to-brain' && !keep;
    return { type: 'command', id: c, name: `/${c}`, sub: w(off ? 'ctx.cmd.save-to-brain.none' : c === 'test' && d.live ? 'tk.cmd.test' : `ctx.cmd.${c}`), off };
  });
  const out = [];
  if (trig.kind === 'any') {
    const g = graphOf(d, p), rev = revisionOf(g);
    const steps = [...g.nodes.map((n) => ({ id: n.id, name: n.name, word: d.nodeTypes[n.type]?.word ?? n.type })), ...g.groups.filter((x) => x.kind === 'loop').map((x) => ({ id: x.id, name: x.label, word: w('wf.loop.word') }))]
      .filter((n) => met(n.name, n.word, 'step')).map((n) => ({ type: 'ref', ref: { kind: 'node', id: n.id, version: rev }, name: n.name, sub: `${n.word} · ${w('ctx.rev', { rev })}`, state: 'ok' }));
    out.push(...head('node', parts.length ? steps : steps.slice(0, PER), steps.length));
  }
  if (trig.kind === 'any' && d.live) { const all = messagesOf(d, p).filter((m) => met(m.text, w('ctx.kind.msg'))), who = (m) => (m.who === 'agent' ? w('tk.architect') : d.people?.[m.who]?.name ?? ''); out.push(...head('msg', all.slice(0, PER).map((m) => ({ type: 'ref', ref: { kind: 'msg', id: m.id, version: null }, name: shortTitle(m.text), sub: who(m), state: 'ok' })), all.length)); }
  for (const kind of trig.kind === 'any' ? ['brain', 'skill', 'file'] : [trig.kind]) {
    const items = inScope(d, p, [kind]).filter((it) => met(it.name, (it.tags ?? []).join(' '), w(`ctx.kind.${kind}`))).map((it) => {
      const v = currentOf(it);
      return v ? { type: 'ref', ref: { kind, id: it.id, version: v.v }, name: it.name, sub: `v${v.v} · ${scopeText(d, it)} · ${sourceText(d, p, v.source ?? it.source)}`, state: 'ok' }
        : { type: 'ref', ref: { kind, id: it.id, version: it.versions?.at(-1)?.v ?? null }, name: it.name, sub: w(`ctx.off.${it.status === 'proposed' || it.status === 'rejected' ? 'draft' : it.status}`), state: it.status, off: true };
    }).sort((a, b) => !!a.off - !!b.off || a.name.localeCompare(b.name));
    const rows = trig.kind === 'any' && !parts.length ? items.slice(0, PER) : items;
    if (trig.kind === 'brain' && met(w('ctx.allNotes'))) rows.unshift({ type: 'ref', ref: { ...ALL_NOTES }, name: w('ctx.allNotes'), sub: w('ctx.allNotesSub'), state: 'ok' });
    out.push(...head(kind, rows, items.length));
    const locked = restrictedIn(d, p, [kind]).length;
    if (locked && trig.kind !== 'any') out.push({ type: 'note', text: w(locked === 1 ? 'ctx.locked1' : 'ctx.locked', { n: locked }) });
  }
  if (trig.kind === 'skill' && ['owner', 'editor'].includes(p.roles?.[d.me]) && !p.archived) {
    const tasks = [{ type: 'task', task: { kind: 'skill-new' }, name: w('ctx.task.new'), sub: w('ctx.task.newSub') },
      ...inScope(d, p, ['skill']).filter((it) => currentOf(it) && mayEdit(d, it, p).ok).map((it) => ({ type: 'task', task: { kind: 'skill-change', id: it.id, version: currentOf(it).v }, name: w('ctx.task.change', { name: it.name }), sub: w('ctx.task.changeSub', { v: currentOf(it).v }) }))].filter((x) => met(x.name));
    if (tasks.length) out.push({ type: 'head', text: w('ctx.h.task') }, ...tasks);
  }
  for (const r of out) if (r.type === 'ref' && taken.some((t) => sameRef(t, r.ref) && String(t.version) === String(r.ref.version))) r.on = true;
  return out;
}
const head = (kind, rows, all) => (rows.length ? [{ type: 'head', text: w(`ctx.h.${kind}`), more: all > rows.length ? all - rows.length : 0 }, ...rows] : []);
export const canPick = (r) => ['ref', 'command', 'task'].includes(r.type) && !r.off;
