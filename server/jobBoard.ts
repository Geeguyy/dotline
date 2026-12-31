// What the builder's pages "งาน" and "งานที่ถูกส่งแก้" need next to a job, read only and counted from the tables that are there:
// how often a person sent it back and why, which checks its last draft failed, the way a round took through the workflow,
// and every draft that was sent back, with the test case it became. Behind job.readAll, for the project of the request (routes.ts).
import type { Context } from './context.ts';
import type { RunRow } from './jobRead.ts';
import { flowOf, readFlow } from './project.ts';
import { getVersion, stepOn, type WorkflowConfig } from './versions.ts';

export type PathStep = { id: string; name: string; kind: string; state: 'ran' | 'off' | 'notReached' };

/** the steps of the workflow in order, and for one round: it ran, its version does not have it, or the round ended before it */
export function pathOf(context: Context, run: Pick<RunRow, 'version'>, ran: { step: string; name: string; kind: string }[]): PathStep[] {
  let config: WorkflowConfig | null = null, flow = context.project.hasWorkflow ? readFlow(context.project).steps : [];
  try { const version = getVersion(context.project.workflowDir, run.version); config = version.config; flow = flowOf(context.project, version).steps; } catch { /* its file is gone: only what ran is known */ }
  const has = (s: (typeof flow)[number]) => config !== null && !(s.onlyWhen && !(config as Record<string, unknown>)[s.onlyWhen]) && !(s.mapStep && !stepOn(config, s.mapStep));
  const known = new Set(flow.map((s) => s.id));
  return [
    ...flow.flatMap((s): PathStep[] => {
      const done = ran.find((r) => r.step === s.id);
      if (done) return [{ id: s.id, name: done.name, kind: done.kind, state: 'ran' }];
      return config ? [{ id: s.id, name: s.name, kind: s.kind, state: has(s) ? 'notReached' : 'off' }] : [];
    }),
    ...ran.filter((r) => !known.has(r.step)).map((r): PathStep => ({ id: r.step, name: r.name, kind: r.kind, state: 'ran' })), // the workflow no longer has it
  ];
}
