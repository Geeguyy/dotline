// What changed between two versions, in words the admin who decides can read: one row per setting that is different,
// with what it was and what it becomes, in the group the page shows it under. Settings that are the same are not listed.
import { WAYS } from './ai/types.ts';
import type { PlanMap } from './plan.ts';
import { agentChanges, askWords, flowChanges } from './flowDiff.ts';
import { maxRoundsOf, type Version, type WorkflowConfig } from './versions.ts';

type Group = 'steps' | 'rules' | 'limits' | 'ai' | 'notes';
/** rest: of a long list the lines after the first ones, before and after side by side; the page has them in a fold */
export type Change = { group: Group; label: string; before: string; after: string; rest?: [string, string][] };

const onOff = (v: unknown) => (v === true ? 'เปิด' : 'ปิด');
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : '(ไม่มี)');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** a list says only what was put in and what was taken out */
function listChange(group: Group, label: string, before: string[] = [], after: string[] = []): Change[] {
  const added = after.filter((x) => !before.includes(x)), gone = before.filter((x) => !after.includes(x));
  if (!added.length && !gone.length) return [];
  return [{ group, label, before: gone.length ? `เอาออก: ${gone.join(', ')}` : before.length ? `ของเดิม ${before.length} รายการ อยู่ครบ` : '(ไม่มี)', after: added.length ? `เพิ่ม: ${added.join(', ')}` : 'ไม่ได้เพิ่ม' }];
}

const TEXTS: [keyof WorkflowConfig, string][] = [
  ['prompt', 'คำสั่งร่าง'], ['aiRule', 'กฎของ AI ที่ตรวจความหมาย'], ['strictPrompt', 'คำสั่งร่างแบบเข้ม'], ['strictRule', 'กฎตรวจแบบเข้ม'],
];
const AI_STEPS = { draft: 'AI ที่ร่าง', judge: 'AI ที่ตรวจความหมาย' } as const;

/** the AI a step of a version asks, in words; ways: also which way it is reached (the latest app) */
export function aiText(config: WorkflowConfig, step: keyof typeof AI_STEPS, ways = false): string {
  const own = config.ai?.[step];
  if (!own && !config.model) return '(ไม่มี)';
  return own ? `${own.model} · effort ${own.effort} · ${own.brand}${ways ? ` · ${WAYS[own.way]}` : ''}` : `${config.model} · effort ${step === 'judge' ? 'low' : config.effort} · ทางหลักของเครื่อง`;
}

/** "S4/strict" → the name of that step, and of its workflow, on the project's map */
export function stepName(map: PlanMap | null, target: string): string {
  const [stepId, workflowId] = target.split('/');
  const step = map?.steps.find((s) => s.id === stepId);
  const workflow = step?.workflows?.find((w) => w.id === workflowId);
  return [step?.name ?? stepId, workflow?.name ?? workflowId].filter(Boolean).join(': ');
}

/** from: the version in use; null = the project has none yet, so everything the first one brings is listed */
export function versionDiff(from: Version | null, to: Version, map: PlanMap | null, ways = false): Change[] {
  const own = flowChanges(from, to), had = from?.notes ?? {}, rows: Change[] = own ?? [], a = from?.config ?? ({ banned: [] } as unknown as WorkflowConfig), b = to.config;
  if (own) return [...rows, ...notesChanged(had, to)];
  const steps = [...new Set([...Object.keys(a.steps ?? {}), ...Object.keys(b.steps ?? {})])].sort();
  for (const s of steps) if ((a.steps?.[s] === true) !== (b.steps?.[s] === true)) rows.push({ group: 'steps', label: `ขั้น "${stepName(map, s)}"`, before: onOff(a.steps?.[s]), after: onOff(b.steps?.[s]) });
  for (const [key, label] of TEXTS) if (!same(a[key], b[key])) rows.push({ group: 'rules', label, before: text(a[key]), after: text(b[key]) });
  rows.push(...listChange('rules', 'คำต้องห้าม', a.banned, b.banned));
  if (a.maxLength !== b.maxLength) rows.push({ group: 'limits', label: 'คำตอบยาวได้ไม่เกิน', before: a.maxLength ? `${a.maxLength} ตัวอักษร` : '(ไม่มี)', after: `${b.maxLength} ตัวอักษร` });
  if (Boolean(a.aiCheck) !== Boolean(b.aiCheck)) rows.push({ group: 'steps', label: 'ให้ AI ตรวจความหมาย', before: onOff(a.aiCheck), after: onOff(b.aiCheck) });
  for (const step of ['draft', 'judge'] as const) if (aiText(a, step, ways) !== aiText(b, step, ways)) rows.push({ group: 'ai', label: AI_STEPS[step], before: aiText(a, step, ways), after: aiText(b, step, ways) });
  rows.push(...agentChanges(from, to));
  rows.push(...listChange('rules', 'คำถามกลับเมื่อข้อมูลไม่ครบ', (a.infoRules ?? []).map((r) => r.ask), (b.infoRules ?? []).map((r) => r.ask)));
  if (!same(a.infoRules, b.infoRules) && !rows.some((r) => r.label === 'คำถามกลับเมื่อข้อมูลไม่ครบ')) rows.push({ group: 'rules', label: 'เมื่อไรถึงถามกลับ', before: (a.infoRules ?? []).map(askWords).join('\n') || '(ไม่มี)', after: (b.infoRules ?? []).map(askWords).join('\n') || '(ไม่มี)' });
  rows.push(...listChange('rules', 'คำที่ส่งไปทางเข้ม', a.riskWords, b.riskWords));
  rows.push(...listChange('rules', 'คำที่ถือว่าเป็นคำถามธรรมดา', a.calmWords, b.calmWords));
  if (Boolean(a.cite) !== Boolean(b.cite)) rows.push({ group: 'steps', label: 'บอกที่มาของแต่ละประโยค', before: onOff(a.cite), after: onOff(b.cite) });
  const rounds = (v: Version | null) => (v ? `${maxRoundsOf(v.config)} รอบ` : '(ไม่มี)');
  if (rounds(from) !== rounds(to)) rows.push({ group: 'limits', label: 'ให้แก้ได้กี่รอบ', before: rounds(from), after: rounds(to) });
  return [...rows, ...notesChanged(had, to)];
}
const notesChanged = (had: Version['notes'], to: Version): Change[] => [...new Set([...Object.keys(had), ...Object.keys(to.notes)])].flatMap((name) => {
  const x = had[name], y = to.notes[name];
  return x?.hash === y?.hash ? [] : [{ group: 'notes' as const, label: `ความรู้ "${name}"`, before: x ? x.text.trim() : '(ไม่ได้ใช้)', after: y ? y.text.trim() : '(เลิกใช้)' }];
});
