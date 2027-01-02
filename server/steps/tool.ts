// A step that uses a tool: one that comes with the app (builtIn.ts) or a system of the company (../connectors/). What it gives becomes the answer, or facts that later steps read.
// Where each value comes from is written in the step: a field of the form, the whole message, the answer so far, a line another tool found, or words of the maker.
import { askSystem } from '../connectors/connectors.ts';
import { builtIn, type Line, type Settings, type ToolResult, ownWords } from './builtIn.ts';
import type { At, KindRun, RoundState } from './kinds.ts';
import { fails, SKIP, type MadeStep } from './made.ts';
import { madeTool, type MadeToolStep } from '../made/step.ts';

/** 'field:<id>' · 'message' · 'answer' · 'fact:<name>' · 'text:<words>' · 'file:<step id>.<output id>' (a file a made tool gave: ../made/step.ts) */
export type Source = string;
export type ToolStep = MadeStep & { tool: string; with?: Record<string, Source>; set?: Settings; put?: 'answer' | 'facts' };
export type Fact = { from: string; name: string; value: string };

export function valueOf(source: Source | undefined, at: Pick<At, 'input' | 'message' | 'answers'>, state: Pick<RoundState, 'draft' | 'facts' | 'gave'>): string {
  const [kind, ...rest] = (source ?? '').split(':'), id = rest.join(':');
  // what was asked back and answered belongs to what was sent
  const more = at.answers.map((a) => a.answer).join('\n');
  if (kind === 'field') return at.input[id] ?? '';
  if (kind === 'answer') return id ? state.gave?.findLast((g) => g.step === id)?.text ?? '' : state.draft;
  if (kind === 'fact') return state.facts.findLast((f) => f.name === id)?.value ?? '';
  if (kind === 'text') return id;
  return [Object.values(at.input).join('\n') || at.message, more].filter(Boolean).join('\n');
}
export const asWords = (lines: Line[]): string => lines.map(([k, v]) => `${k}: ${v}`).join('\n');

export const tool: KindRun = async (at, raw, state) => {
  if ((raw as ToolStep).tool?.startsWith('made:')) { // a tool the company made: its pinned version, in the strict box
    if (state.set && (raw as ToolStep).put === 'answer') return void at.done(null, SKIP, { input: '', output: state.draft });
    return madeTool(at, raw as MadeToolStep, state, (source) => valueOf(source, at, state), fails);
  }
  const step = raw as ToolStep, own = builtIn(step.tool), given = Object.fromEntries(Object.entries(step.with ?? {}).map(([id, source]) => [id, valueOf(source, at, state)])), input = Object.entries(given).map(([k, v]) => `${k}: ${v}`).join('\n');
  if (state.set && step.put === 'answer') return void at.done(null, SKIP, { input, output: state.draft });
  let result: ToolResult, name = own?.name ?? step.tool;
  if (own) result = own.run(given, step.set ?? {}, undefined, at.lang, ownWords(at.lang, at.version.flow, at.held));
  else {
    const said = await askSystem(at.context, at.context.project, step.tool.replace(/^system:/, ''), given, { sort: at.job ? 'job' : 'try', job: at.job ?? null });
    name = said.name; result = said.ok ? { ok: true, lines: said.lines, said: `อ่าน "${name}" ได้ ${said.lines.length} ช่อง` } : { ok: false, lines: [], said: said.words, ...(said.code === 'not-found' ? { empty: true as const } : {}) };
  }
  if (!result.ok) return fails(at, step, state, result.said, { input, output: [asWords(result.lines), result.said].filter(Boolean).join('\n') }, { broke: !result.empty, kind: own ? `tool ${own.id}` : 'system' });
  const words = asWords(result.lines);
  if (step.put === 'answer') { state.draft = words; state.named = []; if (state.bounced) { state.failed = 0; state.bounced = false; } }
  else state.facts = [...state.facts.filter((f) => !result.lines.some(([k]) => k === f.name)), ...result.lines.map(([k, value]): Fact => ({ from: name, name: k, value }))];
  at.done(true, result.said, { input, output: words });
  return undefined;
};
