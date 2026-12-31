// AI เสนอปรับ Brain: from drafts that were sent back, an AI proposes another wording of one note. Nothing it says changes anything by itself: the workflow owner takes it, changes its words first, or refuses.
// One that touches a rule of the company goes to the admin, who decides (A4-rule). A person may write a proposal too: that is how the owner of a workflow asks for another rule.
import { withCode } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { blockOf } from '../architect/ask.ts';
import { noteBody, type Note } from '../brain.ts';

type Returned = { id: number; job: string; message: string; draft: string; reason: string; door: 'web' | 'mcp' };

const SCHEMA = { type: 'object', additionalProperties: false, required: ['proposals'], properties: { proposals: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['note', 'after', 'why', 'jobs'], properties: { note: { type: 'string' }, after: { type: 'string' }, why: { type: 'string', description: 'one short Thai sentence' }, jobs: { type: 'array', items: { type: 'string' } } } } } } };

/** what the AI is given: every return as the AI of the workflow saw it, and the notes they are about */
export function promptOf(returns: Pick<Returned, 'job' | 'message' | 'draft' | 'reason' | 'door'>[], notes: Note[], agent: Agent = withCode('propose')): string {
  return [agent.parts.orders, blockOf('returns', returns.map((r) => `[${r.job}]\nmessage: ${r.message}\ndraft${r.door === 'mcp' ? " (by the person's own AI)" : ''}: ${r.draft}\nreason: ${r.reason}`).join('\n\n')), blockOf('notes', notes.map((n) => `[[${n.name}]]\n${noteBody(n.text).trim()}`).join('\n\n'))].join('\n\n');
}

/** one question to the agent that proposes, and what of its answer can be used, the same for a maker and in the Playground of the app's owner (appAgents/tries.ts) */
export const proposeAsk = (agent: Agent, returns: Parameters<typeof promptOf>[0], notes: Note[]) => ({ purpose: 'propose' as const, system: agent.parts.system, prompt: promptOf(returns, notes, agent), schema: SCHEMA });
export function readProposals(answer: Record<string, unknown>, all: Note[], known: Set<string>) {
  const given = (Array.isArray(answer.proposals) ? answer.proposals : []) as Record<string, unknown>[];
  const good = given.slice(0, 3).flatMap((p) => {
    const name = String(p.note ?? '').replace(/^\[\[(.*)\]\]$/, '$1').trim().normalize('NFC'), after = String(p.after ?? '').trim(), old = all.find((n) => n.name === name) ?? null, jobs = (Array.isArray(p.jobs) ? p.jobs.map(String) : []).filter((j) => known.has(j));
    if (!name || !after || /[/\\]|^\./.test(name) || [...name].length > 60 || after.length > 20_000 || !jobs.length || (old && noteBody(old.text).trim() === after)) return [];
    return [{ name, after, why: String(p.why ?? '').trim().slice(0, 500) || 'AI ไม่ได้บอกเหตุผล', jobs, old }];
  });
  return { given, good };
}

// ---------- the admin: rules of the company ----------
