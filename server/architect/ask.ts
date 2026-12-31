// One AI call of an agent of the app (appAgents/) that belongs to no job: the Architect, a proposal for a note, the reasons put together. It goes the way of the projects made on the pages (config.madeMode): the stand-in until somebody
// says otherwise. It is counted, held against the limits of the company, and never written to the recorded answers of a project.
import type { User } from '../auth.ts';
import { claudeCatalog } from '../ai/catalog.ts';
import { ofAgent } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { routeId, type AskRequest, type AskResult, type Route } from '../llm.ts';
import { fence } from '../checks.ts';
import type { Context } from '../context.ts';
import { mustBeOpen } from '../access.ts';
import { withinLimits } from '../quota.ts';
import { counted } from '../usage.ts';

const OURS = /<(\/?)\s*(returns|lines|brief|asked|orders|input|work|skill|have|tools|means|draft|said|failed|requirements|now)\b([^>]*)>/gi;
/** a block of data of these questions: what stands in it can close no block of ours, nor open one (checks.ts fence knows those of the workflow) */
export const blockOf = (name: string, text: string): string => fence(name, text.replace(OURS, '<$1 $2$3>'));

/** a replayed answer is of no use here: nobody recorded these questions */
export const wayOf = (context: Pick<Context, 'llm'>): Route => (context.llm.made.way === 'recorded' ? { brand: 'claude', way: 'stand-in' } : context.llm.made);
export const isReal = (route: Route): boolean => route.way !== 'stand-in';

export async function askOnce(context: Context, user: User, kind: 'try' | 'test', agent: Agent, request: Pick<AskRequest, 'purpose' | 'system' | 'prompt' | 'schema'> & Partial<AskRequest>): Promise<AskResult> {
  mustBeOpen(context);
  const route = request.route ?? wayOf(context);
  return withinLimits(context, user, { project: context.project.id, need: { calls: isReal(route) ? 1 : 0, api: route.way === 'api' } },
    () => counted(context, user.id, context.project.id, kind).ask({ ...ofAgent(agent), recordKey: '', ...request, route, recordedDir: '' }));
}
/** which AI a page is about to ask, said before the press */
export async function wayFor(context: Context, agent: Agent, chosen?: Route): Promise<{ way: string; real: boolean; ok: boolean; reason: string | null; model: string }> {
  const route = chosen ?? wayOf(context), status = await context.llm.status(route);
  return { way: routeId(route), real: isReal(route), ok: status.ok, reason: status.ok ? null : status.reason, model: isReal(route) ? claudeCatalog().models.find((m) => m.id === agent.model)?.name ?? agent.model ?? '' : 'ตัวแทนในเครื่อง' };
}
