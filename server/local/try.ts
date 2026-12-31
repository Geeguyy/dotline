// A step of this machine in a try or a test: nothing runs. What can be told without it is told: is there such a script, and does what was filled in reach it. The words say what a real job would make.
import type { At, RoundState } from '../steps/kinds.ts';
import type { FlowStep } from '../project.ts';
import { argsFor, entriesOf, FILE_KINDS, inputsFor } from './allow.ts';

export function tryStep({ context, codes: input, done }: At, step: FlowStep & { script?: string }, state: RoundState): void {
  const { entries, wrong } = entriesOf(context.project), one = entries.find((e) => e.id === step.script), entry = one?.entry, said = { input: Object.entries(input).map(([k, v]) => `${k}: ${v}`).join('\n'), output: '' };
  if (!entry) return done(false, wrong ?? one?.wrong ?? `ไม่พบสคริปต์ ${step.script ?? ''} ใน local/steps.json`, said);
  try {
    const files = Object.fromEntries(Object.entries(entry.in).filter(([f, x]) => FILE_KINDS.includes(x.kind) && input[f]).map(([f]) => [f, input[f]]));
    argsFor(entry, { work: '', out: '', from: 1, to: 1, part: entry.parts[0].id, input: inputsFor(entry, input), files });
  } catch (error) { return done(false, (error as Error).message, said); }
  const units = entry.parts.reduce((n, p) => n + p.units, 0), words = `${entry.name}: ${entry.parts.length > 1 ? `${entry.parts.length} ส่วน ` : ''}${units} ${entry.units}`;
  state.draft = [state.draft, `งานจริงจะรัน ${words}`].filter(Boolean).join('\n');
  done(true, 'ค่าที่กรอกส่งถึงสคริปต์ได้ ยังไม่ได้รันสคริปต์ในการลอง', { ...said, output: words });
}
