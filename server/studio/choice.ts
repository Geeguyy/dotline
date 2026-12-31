// The addresses behind the control beside Send (studio/live/chooser.js): what may be chosen, what each project has, and one press that keeps a choice (ai/choice.ts).
import { choiceOf, offers, whyNotOffered, type Choice } from '../ai/choice.ts';
import { NAMES, PROVIDERS, REASONS, refuse } from '../ai/connection.ts';
import { mustBeOperator, resolveAll } from '../ai/operator.ts';
import { ownerIdOf } from '../access.ts';
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { nowIso } from '../util.ts';

/** start: what the agent version of the Architect names. projects: the choices of this person's own projects; one that is not there follows the agent */
export async function choicesOf(context: AppContext, user: User) {
  mustBeOperator(context, user);
  const at = (await resolveAll(context)).positions.find((p) => p.position === 'architect');
  const providers = await Promise.all(PROVIDERS.map(async (id) => { const { code, models } = await offers(context, id); return { id, name: NAMES[id], code, reason: code && REASONS[code], models: models.map((m) => ({ id: m.id, name: m.name, efforts: m.efforts, usual: m.defaultEffort })) }; }));
  const ids = (context.db.prepare('SELECT project FROM studio_choices ORDER BY project').all() as { project: string }[]).map((r) => r.project);
  return { start: at ? { provider: at.provider, model: at.model, effort: at.effort, code: at.code, reason: at.reason } : { provider: null, model: null, effort: null, code: 'position_unknown', reason: REASONS.position_unknown },
    providers, projects: Object.fromEntries(ids.flatMap((id) => { const c = choiceOf(context.db, id, user.id); return c ? [[id, c]] : []; })), words: { model: REASONS.chosen_model_gone, effort: REASONS.chosen_effort_gone } };
}
export async function choose(context: Context, user: User, body: Record<string, unknown>) {
  mustBeOperator(context, user);
  if (ownerIdOf(context.db, context.project.id) !== user.id) throw refuse('choice_not_yours', 403);
  const { provider, model, effort, ...more } = body, words = [provider, model, effort].every((x) => typeof x === 'string' && x.length > 0 && x.length <= 120);
  if (Object.keys(more).length || !words || !(PROVIDERS as unknown[]).includes(provider)) throw refuse('choice_not_allowed', 400);
  const choice = { provider, model, effort } as Choice, no = await whyNotOffered(context, choice);
  if (no) throw refuse(no);
  context.db.prepare('INSERT INTO studio_choices (project, provider, model, effort, by_user, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (project) DO UPDATE SET provider = excluded.provider, model = excluded.model, effort = excluded.effort, by_user = excluded.by_user, at = excluded.at').run(context.project.id, choice.provider, choice.model, choice.effort, user.id, nowIso());
  return choice;
}
