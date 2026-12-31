// May the scripts a version uses run here, now? Asked before anybody sends a job, so that nobody waits for work that cannot begin: whoever turns the version on, the second person,
// the employee and the owner of the app each read it where they stand. The lane asks again when it begins (lane.ts): this is the word beforehand, that one is the lock.
import type { AppContext, Context } from '../context.ts';
import { flowOf, type Project } from '../project.ts';
import { getVersion } from '../versions.ts';
import { approvalFor, entriesOf, localDirOf, printOf, runnerPath, whyNotAllowed } from './allow.ts';
import { whyOff } from './box.ts';
import { madeNotReady } from '../made/step.ts';

/** waits: what stands in the way, in words for those who build it · off: this machine runs no script at all */
export type Scripts = { names: string[]; waits: string[]; off: boolean };
type Asked = Pick<AppContext, 'db' | 'config'>;

/** null: no step of this version runs a script */
export function scriptsOf({ db, config }: Asked, project: Project, versionId: string): Scripts | null {
  const steps = (flowOf(project, getVersion(project.workflowDir, versionId)).steps as { kind: string; script?: string }[]).filter((s) => s.kind === 'local-script');
  if (!steps.length) return null;
  const { entries, wrong } = entriesOf(project), off = whyOff(config), names: string[] = [], waits = [off, wrong].filter((w): w is string => w !== null);
  for (const id of new Set(steps.map((s) => s.script ?? ''))) {
    const one = entries.find((e) => e.id === id), entry = one?.entry, name = entry?.name ?? id;
    names.push(name);
    if (wrong) continue;
    if (!entry) { waits.push(one?.wrong ? `สคริปต์ "${name}" ใช้ไม่ได้: ${one.wrong}` : `ไม่พบสคริปต์ "${name}" ใน local/steps.json`); continue; }
    if (!db.prepare('SELECT 1 FROM local_approvals WHERE project = ? AND entry = ? AND ended_at IS NULL').get(project.id, id)) waits.push(`${whyNotAllowed(db, project.id, id)}: ${name}`);
    const runner = off ? null : runnerPath(config, entry.runner);
    if (runner && 'why' in runner) waits.push(runner.why);
  }
  return { names, waits: [...new Set(waits)], off: off !== null };
}
/** a permission for other content ends as soon as somebody looks, not at the first job: the files are read again only when they have changed */
export async function freshen(context: Context): Promise<void> {
  const { db, project } = context;
  for (const { id } of db.prepare('SELECT entry AS id FROM local_approvals WHERE project = ? AND ended_at IS NULL').all(project.id) as { id: string }[]) {
    const entry = entriesOf(project).entries.find((e) => e.id === id)?.entry;
    if (entry) { try { approvalFor(db, project.id, id, await printOf(entry, localDirOf(project))); } catch { /* a link or an unreadable file: the lane says which */ } }
  }
}
/** what somebody who only uses the app reads; the reasons are for those who build it */
export const NOT_READY = 'แอปนี้ยังรับงานไม่ได้ เพราะสคริปต์ของแอปยังรันในเครื่องนี้ไม่ได้';
export const notReady = (context: Asked & { door?: 'mcp' }, project: Project, version: string): string | null => (scriptsOf(context, project, version)?.waits.length ? NOT_READY : madeNotReady(context, project, version));
