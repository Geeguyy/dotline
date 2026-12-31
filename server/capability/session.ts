// The door of a test session (../studio/sessions.ts): what the key of one opens. It is the one way to a draft that was never released, and it leads to that draft only.
import { archivedOf, ownerIdOf, PAUSED } from '../access.ts';
import type { AppContext, Context } from '../context.ts';
import type { Db } from '../db.ts';
import { nowIso } from '../util.ts';
import { forTrial, getVersion } from '../versions.ts';
import { inputsOf, schemaOf, type Capability } from './list.ts';
import { McpRefusal } from './refuse.ts';
import type { Caller } from './run.ts';
import { readCanvas } from '../studio/canvas.ts';
import { flat, proofOf, rulesFor, type SaidOf } from '../studio/proof.ts';
import type { Proof } from '../studio/missing.ts';
import { langIn } from '../studio/say.ts';
import { written } from '../architect/studio.ts';

export type Row = { id: string; project: string; by_user: number; at: string; until: string; ended_at: string | null; revision: string; key_id: string; revoked: string | null; by: string };
export const READ = 'SELECT s.*, k.revoked_at AS revoked, u.display_name AS by FROM studio_sessions AS s JOIN mcp_keys AS k ON k.id = s.key_id JOIN users AS u ON u.id = s.by_user';
export const standing = (r: Row): 'open' | 'ended' | 'expired' => (r.ended_at || r.revoked ? 'ended' : r.until <= nowIso() ? 'expired' : 'open');

/** the session a key was made for. null: it is a key of another kind, and nothing here is about it */
export const sessionOf = (db: Db, keyId: string): Row | null => (db.prepare(`${READ} WHERE s.key_id = ?`).get(keyId) as Row | undefined) ?? null;
/** what such a key opens: this one draft, while the session is open and the one who opened it still owns the project */
export function sessionAt(context: AppContext, who: Caller, s: Row, app: unknown): Context {
  if (standing(s) !== 'open') throw new McpRefusal('key_revoked', 'This test session has ended. Open a new one on the Testing page.', undefined, 401);
  if (app !== s.project) throw new McpRefusal('no_scope', 'This key opens only the workflow that is being tested.', 'This key opens the one workflow of its test session and nothing else. Call apps_list.');
  const project = context.projects().find((p) => p.id === s.project);
  if (!project || ownerIdOf(context.db, s.project) !== who.user.id) throw new McpRefusal('not_found', 'This workflow was not found.');
  if (archivedOf(context.db, s.project)) throw new McpRefusal('app_paused', PAUSED);
  return { ...context, project: forTrial(project, s.id), door: 'mcp', keyId: who.keyId, trial: true };
}
export function sessionCapability(at: Context, s: Row): Capability {
  const version = getVersion(at.project.workflowDir, s.id);
  return { id: at.project.id, name: at.project.name, about: at.project.about, releaseId: s.id, schemaVersion: schemaOf(version), trial: true, scope: `session:${s.id}`, inputs: inputsOf(version, true) };
}
/** the rules of a step of this session, in the words the AI of the person is given and answers with (said) */
export const rulesAt = (at: Context, s: Pick<Row, 'id'>, step: string) => {
  const steps = getVersion(at.project.workflowDir, s.id).flow?.steps ?? [], owes = readCanvas(at).canvas.steps[step] as { checksMore?: { text: string }[]; evidence?: { name?: string; required?: boolean }[] } | undefined, outs = ((steps.find((x) => x.id === step) as { outputs?: { name: string }[] } | undefined)?.outputs ?? []).map((o) => o.name);
  const beside = (Array.isArray(owes?.evidence) ? owes.evidence : []).filter((e) => e.required !== false && e.name && !outs.some((o) => o === e.name || o.startsWith(`${e.name} (`))).map((e) => ({ text: `Evidence: “${e.name}”` })); // evidence the answer has no place of its own for
  return rulesFor(steps, step, [...beside, ...(owes?.checksMore ?? [])]);
};
/** what was handed in for a step, held against each of its rules (../studio/proof.ts): one Proof for every rule, also for those nothing came for */
export const provedAt = (at: Context, s: Pick<Row, 'id'>, step: string, answer: Record<string, unknown>, said: SaidOf[]): Proof[] => proofOf({ step, rules: rulesAt(at, s, step), answer: flat(answer), said, lang: langIn(written(at).talk) });
export const pageOf = (config: AppContext['config'], company: string, s: Pick<Row, 'id' | 'project'>): string => `http://127.0.0.1:${config.port}/studio/#/c/${encodeURIComponent(company)}/p/${encodeURIComponent(s.project)}/testing/external/${s.id}`;

