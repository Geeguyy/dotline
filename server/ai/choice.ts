// Who answers in one project, when the operator who owns it chose: Claude Code or Codex, one of its models, one of the efforts of that model. Agent, version, instructions and set are never part of it.
// The lists are the ones of the connected programs, read again at every question. What is not in them is a reason; nothing else is ever taken in its place.
import { ownerIdOf } from '../access.ts';
import { allowedBrands } from '../aiSettings.ts';
import { appRefuses, companyInHand } from '../companyScope.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db.ts';
import type { ModelOption } from './catalog.ts';
import { connectionOf, type Reason } from './connection.ts';
import type { Brand } from './types.ts';

type Ctx = Pick<AppContext, 'config' | 'db' | 'llm'>;
export type Choice = { provider: Brand; model: string; effort: string };

/** the choice kept for a project, while it is this person's own. null: what the agent version names */
export function choiceOf(db: Db, project: string, user: number): Choice | null {
  if (ownerIdOf(db, project) !== user) return null;
  return (db.prepare('SELECT provider, model, effort FROM studio_choices WHERE project = ?').get(project) as Choice | undefined) ?? null;
}
/** what a provider offers now, or why it is closed */
export async function offers(context: Ctx, brand: Brand): Promise<{ code: Reason | null; models: ModelOption[] }> {
  const { db } = context, connection = connectionOf(context), no = (code: Reason) => ({ code, models: [] });
  if (appRefuses(db, brand, 'account')) return no('provider_closed');
  if (companyInHand() !== null && !allowedBrands(db).includes(brand)) return no('provider_closed_company');
  await connection.check(brand);
  const closed = connection.closed(brand);
  if (closed) return no(closed);
  const list = await context.llm.catalog(brand, 'account');
  return list.reason ? no('list_unread') : { code: null, models: list.models.filter((m) => !appRefuses(db, brand, 'account', m.id)) };
}
/** null: the program offers it now */
export async function whyNotOffered(context: Ctx, { provider, model, effort }: Choice): Promise<Reason | null> {
  const { code, models } = await offers(context, provider), found = models.find((m) => m.id === model);
  return code ?? (!found ? 'chosen_model_gone' : !found.efforts.includes(effort) ? 'chosen_effort_gone' : null);
}
