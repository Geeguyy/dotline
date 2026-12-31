// What stands in the composer: a step, a note, a Skill or a file, each with its ID and exact version. A step's version is the revision of
// the draft it was picked from. Read again every time it is shown or sent, so a revoked or missing one never passes as read. No DOM here.
import { graphOf } from '../model.js';
import { revisionOf } from '../testing/pins.js';
import { nodeOf, groupOf } from '../workflow/graph.js';
import { itemOf } from '../resources.js';
import { look } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { shortTitle } from './talk.js';
import { w } from '../words.js';
import '../words.remember.js';

export const REF_KINDS = ['node', 'brain', 'skill', 'file', 'msg'];
export const ALL_NOTES = { kind: 'brain', id: '*', version: null }; // every approved note of the project
export const sameRef = (a, b) => a.kind === b.kind && a.id === b.id;
export const stepIn = (g, id) => nodeOf(g, id) ?? groupOf(g, id) ?? null;
const stepName = (x) => x.name ?? x.label;

// a reference without a version gets the one of now: the draft's revision, or the newest approved version
export function pinRef(d, p, r) {
  if (!r?.id) return null;
  const id = r.id, kind = r.kind === 'step' ? 'node' : r.kind;
  if (!REF_KINDS.includes(kind)) return null;
  if (kind === 'brain' && id === '*') return { ...ALL_NOTES };
  if (r.version != null) return { kind, id, version: String(r.version) };
  if (kind === 'msg') return { kind, id, version: null };
  if (kind === 'node') return { kind, id, version: revisionOf(graphOf(d, p)) };
  const x = look(d, p, { ...r, kind }), it = x.state === 'restricted' ? null : itemOf(d, kind, id);
  return { kind, id, version: currentOf(it)?.v ?? it?.versions?.at(-1)?.v ?? null };
}
export function pinRefs(d, p, refs) {
  const out = [];
  for (const r of refs ?? []) { const x = pinRef(d, p, r); if (x && !out.some((y) => sameRef(x, y))) out.push(x); }
  return out;
}

export function scopeText(d, it) {
  const s = it?.scope ?? { level: 'platform' };
  return s.level === 'platform' ? w('res.scope.platform') : s.level === 'company' ? w('res.scope.company', { name: d.companies.find((c) => c.id === s.id)?.name ?? s.id }) : w('res.scope.project', { name: d.projects[s.id]?.name ?? s.id });
}
export function sourceText(d, p, s) {
  if (!s) return w('br.src.none');
  if (s.kind === 'message') { const t = d.threads?.[s.thread]; return t && t.project === p.id && !t.deleted ? w('br.src.message', { thread: t.title }) : w('br.src.messageGone'); }
  if (s.kind === 'run') return s.run;
  if (s.kind === 'file') return w('br.src.file', { file: s.file });
  if (s.kind === 'agent-lab') return w('res.src.lab');
  return w('br.src.person', { who: d.people?.[s.by]?.name ?? s.by });
}

/** the messages of the talk of a project, the newest first: what @ can point at */
export const messagesOf = (d, p) => Object.values(d.threads ?? {}).filter((t) => t.project === p.id && !t.deleted).flatMap((t) => t.items.filter((i) => i.type === 'msg' && !i.passing && !i.superseded && i.text).map((i) => ({ ...i, thread: t.id }))).reverse();

// One reference as it stands now. state: ok · moved (the draft has another revision) · draft · revoked · archived · retired · restricted · missing.
// ok says that it may be sent. Of a restricted one nothing is said but that.
export function readRef(d, p, r) {
  const base = { ref: r, kind: r.kind, key: `${r.kind}:${r.id}`, version: r.version };
  if (r.kind === 'node') {
    const g = graphOf(d, p), x = stepIn(g, r.id), rev = revisionOf(g);
    if (!x) return { ...base, state: 'missing', ok: false, name: r.id, v: r.version ? w('ctx.rev', { rev: r.version }) : w('ctx.src.draft'), scope: '', source: '' };
    const state = r.version === rev ? 'ok' : 'moved';
    return { ...base, state, ok: state === 'ok', name: stepName(x), step: x, v: r.version ? w('ctx.rev', { rev: r.version }) : w('ctx.src.draft'), now: rev, scope: w('res.scope.project', { name: p.name }), source: w('ctx.src.draft') };
  }
  if (r.kind === 'brain' && r.id === '*') return { ...base, state: 'ok', ok: true, all: true, name: w('ctx.allNotes'), v: '', scope: w('res.scope.project', { name: p.name }), source: w('ctx.src.brain') };
  if (r.kind === 'msg') { const m = messagesOf(d, p).find((i) => i.id === r.id); return { ...base, state: m ? 'ok' : 'missing', ok: !!m, thread: m?.thread, name: m ? shortTitle(m.text, r.id) : r.id, v: '', scope: '', source: w('ctx.src.talk') }; }
  const x = look(d, p, r);
  if (x.state === 'restricted') return { ...base, state: 'restricted', ok: false, name: w('ctx.restricted'), v: '', scope: '', source: '' };
  const it = x.item, v = r.version != null ? `v${r.version}` : '';
  if (!it) return { ...base, state: 'missing', ok: false, name: r.id, v, scope: '', source: '' };
  const state = x.state === 'approved' ? 'ok' : x.state;
  return { ...base, state, ok: state === 'ok', name: it.name, item: it, content: x.version?.content ?? '', v, newer: currentOf(it) && String(currentOf(it).v) !== String(r.version) ? currentOf(it).v : null, scope: scopeText(d, it), source: sourceText(d, p, x.version?.source ?? it.source) };
}
// why a reference may not be sent, in one sentence; null when it may
export const whyNot = (x) => (x.ok ? null : w(`ctx.no.${x.state}`, { name: x.name, v: x.v, now: x.now ?? '' }));
export const notSendable = (d, p, refs) => (refs ?? []).map((r) => readRef(d, p, r)).filter((x) => !x.ok);
// for today: a step at today's revision, an item that may no longer be used at its approved version; what is gone is left out
export function refresh(d, p, refs) {
  const out = [], left = [];
  for (const r of refs ?? []) {
    const x = readRef(d, p, r);
    if (x.ok) { out.push(r); continue; }
    const again = x.state === 'moved' ? pinRef(d, p, { kind: r.kind, id: r.id }) : null;
    if (again) out.push(again); else left.push(x);
  }
  return { refs: out, left };
}
// what a thread is about: the references of its messages, the latest first, each once
export function aboutOf(t) {
  const out = [];
  for (const i of [...(t?.items ?? [])].reverse()) for (const r of i.refs ?? []) if (!out.some((x) => sameRef(x, r))) out.push(r);
  return out;
}
