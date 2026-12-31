// Which work holds which version of an agent in jobs: every version of a workflow that is in use, and those that open jobs are tied to. For the owner of the app only counts and names of companies go out;
// the names of the workflows are for the admin of that company.
import type { AppContext } from '../context.ts';
import { agentsAsked } from '../flowDiff.ts';
import { flowOf, type Project } from '../project.ts';
import type { MadeStep } from '../steps/made.ts';
import { aiFor, getLive, listVersions, VERSION_OF_JOB, type Version } from '../versions.ts';
import { pinOf } from './door.ts';

export type Holder = { company: string; project: string; name: string; workflowVersion: string; agent: string; version: number; live: boolean; models: string[] };
/** which models an agent in jobs is asked on in this version: the one of each step that asks it */
const modelsOf = (v: Version, agent: string): string[] => [...new Set(v.form ? (v.flow!.steps as MadeStep[]).filter((s) => s.kind === 'check' && (s.rules ?? []).some((r) => r.rule === 'ai-reads')).map((s) => s.model ?? v.config.model) : [aiFor(v.config, agent === 'judge' ? 'judge' : 'draft').model])];
export function holdersOf(context: Pick<AppContext, 'db' | 'projects'>, projects: Project[] = context.projects()): Holder[] {
  const { db } = context, open = db.prepare(`SELECT DISTINCT ${VERSION_OF_JOB} AS version FROM jobs WHERE jobs.project = ? AND jobs.trial = 0 AND jobs.state IN ('queued', 'running', 'asking', 'waiting')`);
  return projects.filter((p) => p.hasWorkflow).flatMap((p) => {
    const live = getLive(db, p.workflowDir).version, held = new Set([live, ...(open.all(p.id) as { version: string | null }[]).map((r) => r.version ?? '')].filter(Boolean));
    return listVersions(p.workflowDir).filter((v) => held.has(v.id)).flatMap((v) => agentsAsked(v, flowOf(p, v)).map((agent) => ({ company: p.company, project: p.id, name: p.name, workflowVersion: v.id, agent, version: pinOf(v.config, agent), live: v.id === live, models: modelsOf(v, agent) })));
  });
}
