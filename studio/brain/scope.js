// Who may see and use an item. Three answers: 'ok', 'restricted' (of this project's reach, but this person may not read it: it is named
// so, without its content) and 'out' (of another project or company: not offered, not found, and never said to exist).
import { fits, canRead, catalogue, itemOf } from '../resources.js';
import { usable, versionAt, versionState } from './versions.js';

export function access(d, it, p) {
  if (!it || !fits(it, p)) return 'out';
  if (!canRead(d, it, p.id)) return 'restricted';
  return 'ok';
}
// the notes, Skills or files a project's pages may list
export const inScope = (d, p, kinds = ['brain']) => catalogue(d, kinds).filter((it) => access(d, it, p) === 'ok');
export const restrictedIn = (d, p, kinds = ['brain']) => catalogue(d, kinds).filter((it) => access(d, it, p) === 'restricted').map((it) => ({ id: it.id, kind: it.kind, scope: it.scope.level }));

// One reference as this project may use it today. state: approved · draft · revoked · archived · retired · restricted · missing.
// "restricted" is all that is said of an item out of reach: no name, no text, not whose it is.
export function look(d, p, r) {
  const it = itemOf(d, r.kind, r.id);
  if (!it) return { state: 'missing', ref: r };
  if (access(d, it, p) !== 'ok') return { state: 'restricted', ref: r };
  const v = versionAt(it, r.version);
  if (!v) return { state: !it.versions?.length && (r.version == null || it.draft) ? 'draft' : 'missing', ref: r, item: it };
  return { state: usable(it, v) ? 'approved' : versionState(it, v.v), ref: r, item: it, version: v };
}

// may this person change the item, and if not, why (a word key)
export function mayEdit(d, it, p) {
  const level = it.scope?.level ?? 'platform';
  if (access(d, it, p) !== 'ok') return { ok: false, why: 'br.ro.restricted' };
  if (level === 'platform') return { ok: false, why: 'br.ro.platform' };
  if (p.archived) return { ok: false, why: 'br.ro.archived' };
  if (level === 'company') return it.owner === d.me ? { ok: true } : { ok: false, why: 'br.ro.company', who: it.owner };
  return ['owner', 'editor'].includes(p.roles?.[d.me]) ? { ok: true } : { ok: false, why: 'br.ro.role' };
}
// a reviewer may decide on a proposal, without writing one
export function mayApprove(d, it, p) {
  const e = mayEdit(d, it, p);
  if (d.live && e.ok && it.kind === 'brain') { if (it.rule) return { ok: false, why: 'br.ro.rule' }; if (p.owner !== d.me) return { ok: false, why: 'br.ro.owner', who: p.owner }; } // the server's own rule
  return e.ok || e.why !== 'br.ro.role' || p.roles?.[d.me] !== 'reviewer' ? e : { ok: true };
}
