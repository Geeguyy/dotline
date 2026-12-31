// What stands beside a tool in the draft that asked for it, told to the Tool Builder and the Evaluator alike: a json or text value has no form of its own in a spec, so without this each of them invents one, the
// tests of one and the code of the other do not meet, and two tools that each pass alone do not join. Told: the steps before that give this tool its inputs and the steps after that take its outputs, with
// the orders of an AI step (they say the form it answers in), the spec of a tool, and one value another built tool really gave or was given in a test that passed. It is of other steps only: neither the code nor
// a test of the tool itself can stand here, so the Evaluator stays independent. Read from the draft of the project in hand, never from another company.
import type { Context } from '../context.ts';
import { readFile } from '../projectParts.ts';
import { newestOf, resultsOf } from './store.ts';
import { refOf } from './spec.ts';

type Step = { id: string; name: string; kind?: string; tool?: string | null; with?: Record<string, string>; does?: string };
const MOST_EACH = 3000, MOST_ALL = 14_000;
const idOf = (tool: string | null | undefined): string | null => (!tool ? null : tool.startsWith('wanted:') ? tool.slice(7) : refOf(tool)?.id ?? null);
const cut = (s: string, most = MOST_EACH): string => (s.length <= most ? s : `${s.slice(0, most)} … (cut here, ${s.length} characters in all)`);

export function joinsOf(context: Context, company: string, tool: string): string {
  const value = readFile(context.project, 'draft/flow.json')?.value as { steps?: Step[] } | undefined, steps = Array.isArray(value?.steps) ? value.steps : [];
  const at = steps.findIndex((s) => idOf(s.tool) === tool);
  if (at < 0) return '';
  const me = steps[at], reads = Object.entries(me.with ?? {}).filter(([, from]) => from), lines = [`This tool is step ${me.id} "${me.name}". It reads: ${reads.map(([k, from]) => `${k} from ${from}`).join(', ') || 'nothing of the draft'}.`];
  const tellTool = (s: Step, before: boolean): string | null => {
    const id = idOf(s.tool); if (!id || id === tool) return null;
    const v = newestOf(context.db, company, id), spec = v?.spec ?? (s as { wanted?: { purpose?: string; inputs?: unknown; outputs?: unknown } }).wanted;
    if (!spec) return null;
    const passed = v ? resultsOf(context.db, company, v).filter((r) => r.passed) : [], usual = v?.tests.find((t) => !t.expect.some((e) => e.of === 'error') && passed.some((r) => r.test === t.id));
    const sample = !usual ? null : before ? `It really gave, in a test that passed: ${cut(passed.find((r) => r.test === usual.id)!.got)}` : `It was really given, in a test that passed: ${cut(JSON.stringify(usual.given))}`;
    return `Step ${s.id} "${s.name}" is the tool ${id}: ${cut(String(spec.purpose ?? ''), 1500)}\n  ${before ? `gives ${JSON.stringify(spec.outputs)}` : `takes ${JSON.stringify(spec.inputs)}, reading ${JSON.stringify(s.with ?? {})}`}\n  ${sample ?? 'It is not built yet: nobody knows the exact form of its values.'}`;
  };
  for (const s of steps.slice(0, at)) { const said = s.kind === 'ai' ? `Step ${s.id} "${s.name}" is an AI step. A step after it reads its answer as "answer". Its orders, which say the form it answers in: ${cut(String(s.does ?? ''))}` : tellTool(s, true); if (said) lines.push(said); }
  for (const s of steps.slice(at + 1)) { const said = tellTool(s, false); if (said) lines.push(said); }
  return `THE STEPS BESIDE THIS TOOL. A value that comes from one of them has the form that step gives; use exactly those names and that nesting. Where a form is not known yet, follow the words of the spec, and refuse in plain words what does not fit.\n${cut(lines.join('\n\n'), MOST_ALL)}`;
}
