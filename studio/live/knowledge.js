// The notes and Skills the server keeps of one project (GET /api/notes, /api/project-skills) → the items Brain and Skills read, and the working draft of one, which the server keeps apart from its versions.
// Approved is said only of a version a person pressed Approve on, as the server's log has it. No DOM: tested without a browser.
import { keyOf } from './drafts.js';
const stands = (v, idOf) => ({ approval: v.approved ? { by: idOf(v.approved.by), at: v.approved.at } : null, ...(v.revoked ? { revoked: { by: idOf(v.revoked.by), at: v.revoked.at, why: v.revoked.why } } : {}) });
const resting = (vs) => (vs.some((v) => v.approval && !v.revoked) ? 'approved' : vs.some((v) => v.revoked) ? 'revoked' : 'draft');
/** a file that was put there by hand has no version kept, or another one than it says now: what it says now is the newest, and nobody approved it */
const historyIn = (n) => { const h = n.history ?? []; return !h.length || n.outside ? [...h, { version: (h.at(-1)?.version ?? 0) + 1, at: n.outside ? null : n.at, by: n.outside ? null : n.by, why: n.outside ? 'Changed outside the app' : '', text: n.text }] : h; };
export function knowledge(project, notes, skills, idOf) {
  const scope = { level: 'project', id: project };
  const item = (id, kind, name, versions, more) => { const vs = versions.map((v) => ({ v: String(v.version), at: v.at, by: idOf(v.by), change: v.why === 'รุ่นแรก' ? 'First version' : v.why || '', content: v.text, ...stands(v, idOf) })), by = vs[0]?.by ?? null; return [id, { id, kind, name, scope, owner: by, status: resting(vs), source: { kind: 'person', by, at: vs[0]?.at ?? null }, tags: [], versions: vs, ...more }]; };
  return {
    brain: Object.fromEntries([...(notes?.away ?? []).map((n) => item(n.id, 'brain', n.name, historyIn(n), { type: 'note', status: 'archived', entry: n.entry })), ...(notes?.notes ?? []).map((n) => item(n.id, 'brain', n.name, historyIn(n), { type: 'note', seen: n.hash, rev: n.rev, ...(n.rule ? { rule: true } : {}) }))]),
    skills: Object.fromEntries((skills?.skills ?? []).map((s) => item(s.id, 'skill', s.name, s.versions, { seen: s.now }))),
  };
}

// ---------- the working draft: words nobody has approved. The server keeps them (drafts.js) ----------
const STORE = { brain: 'brain', skill: 'skills' };
/** what stands in the items → the rows that are kept. seen: the version the words were begun on, so that a newer one is never written over unseen */
export function draftsOf(d, project, had) {
  const out = {};
  for (const kind of ['brain', 'skill']) for (const it of Object.values(d[STORE[kind]] ?? {})) if (it.scope?.id === project && it.draft) { const key = keyOf(project, kind, it.id), was = had[key]; out[key] = { project, kind, id: it.id, name: it.name, content: it.draft.content, at: it.draft.at, base: it.draft.base, seen: was ? was.seen : it.seen ?? null, ...((was ? !was.fresh : it.versions.length) ? {} : { fresh: true }) }; }
  return out;
}
/** and back onto the items the server gave. One whose note is gone has its words still, as a note nobody has yet. → the keys that stand on the page */
export function layDrafts(d, project, kept, state = () => null) {
  const laid = [];
  for (const [key, x] of Object.entries(kept)) {
    const all = d[STORE[x.kind]], it = all[x.id], by = x.by ?? d.me, draft = { content: x.content, at: x.at, by, base: x.base, saving: state(key) };
    if (it && it.versions.at(-1)?.content === x.content) continue;
    laid.push(key); all[x.id] = it ? { ...it, draft } : { id: x.id, kind: x.kind, ...(x.kind === 'brain' ? { type: 'note' } : {}), name: x.name, scope: { level: 'project', id: project }, owner: by, status: 'draft', source: { kind: 'person', by, at: x.at }, tags: [], versions: [], draft: { ...draft, base: null } };
  }
  return laid;
}
