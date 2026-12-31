// What a version reads from the systems of the company, in words for whoever decides on it: a version holds only the code of a system, and the admin may give it another name.
import type { AppContext, Context } from '../context.ts';
import type { Project } from '../project.ts';
import type { Change } from '../versionDiff.ts';
import type { Version } from '../versions.ts';

const SYSTEM = /system:([\w-]+)/g;
const rowOf = ({ db }: Pick<AppContext, 'db'>, company: string, code: string) => db.prepare('SELECT id, name, state, updated_at AS changed FROM connectors WHERE company_id = ? AND code = ?').get(company, code) as { id: number; name: string; state: string; changed: string } | undefined;
export const systemNames = (context: Pick<AppContext, 'db'>, company: string, words: string): string => words.replace(SYSTEM, (_, code: string) => `ระบบ "${rowOf(context, company, code)?.name ?? code}"`);
export const named = (context: Pick<AppContext, 'db'>, project: Pick<Project, 'company'>, changes: Change[]): Change[] => changes.map((c) => ({ ...c, before: systemNames(context, project.company, c.before), after: systemNames(context, project.company, c.after) })); // the rest of a long table names no system

/** the codes of the systems the steps of a version read, one for each such step */
export const systemsIn = (version: Version): string[] => (version.flow?.steps ?? []).flatMap((s) => { const m = /^system:([\w-]+)$/.exec(String((s as { tool?: string }).tool ?? '')); return m ? [m[1]] : []; });
/** the systems this version reads: null when none. changed: the admin changed it after the version was made, so its test read something else */
export function readsOf(context: Context, version: Version): { name: string; off: boolean; changed: string | null; last: { at: string; ok: boolean } | null }[] | null {
  const codes = [...new Set(systemsIn(version))];
  if (!codes.length) return null;
  return codes.map((code) => {
    const r = rowOf(context, context.project.company, code), last = r && context.db.prepare('SELECT at, result FROM connector_calls WHERE connector_id = ? ORDER BY id DESC LIMIT 1').get(r.id) as { at: string; result: string } | undefined;
    return { name: r?.name ?? code, off: r?.state !== 'on', changed: r && r.changed > version.createdAt ? r.changed : null, last: last ? { at: last.at, ok: ['ok', 'not-found'].includes(last.result) } : null };
  });
}
