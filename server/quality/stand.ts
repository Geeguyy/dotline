// Whose press approved which version of a note or a Skill, and who took that back. A version itself never changes, so the approval stands beside it, in the company's log, which is only ever added to
// (audit.ts): who, when, and the print of the very words that were read. Words that are other ones now, whoever wrote them, were approved by nobody.
import fs from 'node:fs';
import path from 'node:path';
import { ownerIdOf } from '../access.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { Refusal } from '../util.ts';

export type Kind = 'note' | 'skill';
type Said = { by: string; at: string; why: string };
export type Stand = { approved: Said | null; revoked: Said | null };
const WORDS: Record<string, string> = { 'note.approve': 'Approved', 'skill.approve': 'Approved', 'note.revoke': 'Took back the approval of', 'skill.revoke': 'Took back the approval of' };
const rowsOf = ({ db }: Pick<Context, 'db'>, project: string, target: string | null) => (db.prepare(`SELECT audit_log.id, action, target, detail, audit_log.at, actor_id AS by_id, display_name AS name FROM audit_log JOIN users ON users.id = actor_id WHERE action IN ('note.approve', 'note.revoke', 'skill.approve', 'skill.revoke') AND ${target ? 'target = ?' : "substr(target, 1, length(?) + 1) = ? || '/'"} AND audit_log.at >= (SELECT created_at FROM projects WHERE id = ?) ORDER BY audit_log.id`)
  .all(...(target ? [target] : [project, project]), project) as { id: number; action: string; target: string; detail: string; at: string; by_id: number; name: string }[]).map((r) => ({ ...r, detail: JSON.parse(r.detail) as { version: number; print: string; name: string; why?: string } }));
const targetOf = (project: string, kind: Kind, id: string): string => `${project}/${kind}:${id}`;

/** how each version of one thing stands */
export function standsOf(context: Pick<Context, 'db' | 'project'>, kind: Kind, id: string): (version: number, print: string) => Stand {
  const rows = rowsOf(context, context.project.id, targetOf(context.project.id, kind, id));
  return (version, print) => {
    let out: Stand = { approved: null, revoked: null };
    for (const r of rows) { const said = { by: r.name, at: r.at, why: String(r.detail.why ?? '') }; if (r.action.endsWith('.approve')) { if (r.detail.version === version && r.detail.print === print) out = { approved: said, revoked: null }; } else if (out.approved && !out.revoked) out = { ...out, revoked: said }; }
    return out;
  };
}
/** the press itself. Who may is asked before, where the thing is known */
export function putStand(context: Context, user: User, what: 'approve' | 'revoke', kind: Kind, x: { id: string; version: number; print: string; name: string; why?: string }): void {
  record(context.db, user, `${kind}.${what}`, targetOf(context.project.id, kind, x.id), { project: context.project.name, version: x.version, print: x.print, name: x.name, ...(x.why ? { why: x.why.trim().slice(0, 300) } : {}) });
}
/** for Recent activity of Engineering */
export const standMoves = (context: Pick<Context, 'db'>, project: string) => rowsOf(context, project, null).slice(-60).map((r) => ({ id: r.id, at: r.at, by: r.by_id, name: r.name, text: `${WORDS[r.action]} “${r.detail.name}”${r.action.endsWith('.approve') ? ` v${r.detail.version}` : ''}`, ref: { kind: r.action.split('.')[0], id: r.target.slice(r.target.indexOf(':') + 1) } }));

export type Kept = { version: number; print: string };
/** one press on the newest version: approve it, or take back what was approved */
export function stand(context: Context, user: User, kind: Kind, body: Record<string, unknown>, x: { id: string; name: string; versions: Kept[]; fresh: boolean }) {
  const word = kind === 'note' ? 'note' : 'Skill', last = x.versions.at(-1), no = (code: string, words: string, status = 409) => new Refusal(words, status, { code: `${kind}_${code}` }), of = standsOf(context, kind, x.id), good = (v: Kept) => { const s = of(v.version, v.print); return Boolean(s.approved && !s.revoked); };
  if (!last) throw no('nothing', `This ${word} has no version yet.`);
  if (!x.fresh) throw no('stale', `This ${word} was changed since this page read it. Read it as it is now first; nothing was approved.`);
  if (body.what === 'approve') { if (good(last)) throw no('nothing', `Version ${last.version} is approved already.`); } else if (body.what !== 'revoke') throw no('invalid', 'Approve, or take the approval back.', 400); else if (!x.versions.some(good)) throw no('nothing', `No version of this ${word} is approved.`);
  putStand(context, user, body.what as 'approve' | 'revoke', kind, { id: x.id, name: x.name, version: last.version, print: last.print, why: typeof body.why === 'string' ? body.why : '' });
  return { ok: true, id: x.id, version: last.version };
}
export const ownerOnly = (context: Context, user: User): void => { if (ownerIdOf(context.db, context.project.id) !== user.id) throw new Refusal('Only the owner of the project approves its notes. Tell them what you wrote.', 403, { code: 'not_owner' }); };
export const textIn = (dir: string, file: string): string => { try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch { return ''; } };
