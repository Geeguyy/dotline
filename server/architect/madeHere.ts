// The made tools of this company that a step may name, as the Architect reads them in <tools>: only registered versions, each as made:<id>@<version> with its inputs and outputs (server/made/spec.ts).
// Whether a tool may be built here at all is the machine's to say (config.madeTools, the box's probe: server/made/). The registry is the core's (T1); this file only reads it.
import type { Context } from '../context.ts';
import { refText, type Input, type Output, type ToolSpec } from '../made/spec.ts';
import type { ToolHere } from './draft.ts';
import { companyOf } from '../access.ts';
import { toolsOf, versionsOf } from '../made/store.ts';

/** a registered version as the registry gives it; spec without code is enough here */
export type Registered = Pick<ToolSpec, 'id' | 'version' | 'name' | 'purpose' | 'inputs' | 'outputs'>;
export type MadeHere = { on: boolean; why: string | null; language: string; tools: ToolHere[] };
export const MADE_OFF = 'the owner of this machine has not turned made tools on', MADE_LANGUAGE = 'python 3 (standard library only)';

/** a registered version as a tool a step may name */
export const madeTool = (t: Registered): ToolHere => ({
  id: refText({ id: t.id, version: t.version }), name: t.name, sort: 'made', builtIn: false,
  in: t.inputs.map((p: Input) => ({ id: p.id, name: p.name, kind: p.kind, must: p.must })),
  outs: t.outputs.map((p: Output) => ({ id: p.id, name: p.name, kind: p.kind })),
  words: `a tool made for this company, registered in version ${t.version}: ${t.purpose} Text, number and json outputs become facts (fact:<output id>); file outputs stay with the job and a later step reads them as file:<step id>.<output id>.`,
});

/** whether the machine's own config lets a tool be built here: it holds { on, python, programs } (config.ts madeOf); a test may say true alone. The one place that reads it, for the Architect of a project and of the owner's Playground alike */
export function madeOn(config: { madeTools?: unknown }): boolean {
  const made = config.madeTools;
  return made === true || (typeof made === 'object' && made !== null && (made as { on?: unknown }).on === true);
}
/** the programs the box gives a made tool: those of madeTools.programs, where the box itself looks (made/box.ts), not the runners of the owner's scripts */
export const madePrograms = (config: { madeTools?: unknown }): Record<string, unknown> => ((config.madeTools as { programs?: Record<string, unknown> } | null | undefined)?.programs ?? {});

/** what this company may use of its made tools, and whether this machine may build one now */
export function madeHere(context: Context, registered: Registered[] = registeredOf(context)): MadeHere {
  const on = madeOn(context.config);
  return { on, why: on ? null : MADE_OFF, language: MADE_LANGUAGE, tools: registered.map(madeTool) };
}

/** the registered versions of this company's made tools that are not switched off, each one by itself: a step names one version, and there is no latest (server/made/store.ts) */
export function registeredOf(context: Pick<Context, 'db' | 'project'>): Registered[] {
  const company = companyOf(context.db, context.project.id);
  if (!company) return [];
  return toolsOf(context.db, company).filter((t) => !t.offAt).flatMap((t) => versionsOf(context.db, company, t.id).filter((v) => v.state === 'registered' && v.registeredAt).map((v) => ({ id: t.id, version: v.version, name: v.spec.name, purpose: v.spec.purpose, inputs: v.spec.inputs, outputs: v.spec.outputs })));
}
