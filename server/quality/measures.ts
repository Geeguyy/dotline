// คุณภาพ: what people did with the answers, and what the checks did, on the measures of D06. Counted from the rows of real jobs each time it is asked; under 20 decided jobs the page shows counts and never a
// share. Why work was sent back is one of five reasons; the free line beside it can be put together by an AI, one press and one call, kept with who pressed.
import type { Agent } from '../appAgents/shelf.ts';
import { blockOf } from '../architect/ask.ts';

type Group = { name: string; returns: number[] };

const SCHEMA = { type: 'object', additionalProperties: false, required: ['groups'], properties: { groups: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'lines'], properties: { name: { type: 'string' }, lines: { type: 'array', items: { type: 'integer' } } } } } } };
/** one question to the agent that groups, and how its answer is read, the same for a maker and in the Playground of the app's owner (appAgents/tries.ts) */
export const groupAsk = (agent: Agent, reasons: string[]) => ({ purpose: 'group' as const, system: agent.parts.system, prompt: [agent.parts.orders, blockOf('lines', reasons.map((r, i) => `${i + 1}. ${r.replace(/\s+/g, ' ')}`).join('\n'))].join('\n\n'), schema: SCHEMA });
export function readGroups(answer: Record<string, unknown>, lines: { id: number }[]): Group[] {
  const seen = new Set<number>(), groups: Group[] = (Array.isArray(answer.groups) ? answer.groups as { name?: unknown; lines?: unknown }[] : []).slice(0, 8).map((g) => ({ name: String(g.name ?? '').trim().slice(0, 120) || 'ไม่มีชื่อเรื่อง', returns: (Array.isArray(g.lines) ? g.lines : []).flatMap((n) => { const l = lines[Number(n) - 1]; if (!l || seen.has(l.id)) return []; seen.add(l.id); return [l.id]; }) })).filter((g) => g.returns.length);
  const rest = lines.filter((l) => !seen.has(l.id)); // what it left out is said, not lost
  return rest.length ? [...groups, { name: LEFT_OUT, returns: rest.map((l) => l.id) }] : groups;
}
export const LEFT_OUT = 'ที่ AI ไม่ได้จัดกลุ่ม';
