// Asking Brain (the admin, and in the latest app a builder about their own projects: brainScope.ts askingFor): code finds the notes first; the AI may only answer from those notes,
// and code checks the notes it names. The AI reads; nothing here can write to Brain.
import type { Agent } from './appAgents/shelf.ts';
import { type ScopedNote } from './brainScope.ts';
import { fence } from './checks.ts';

/** "In the answer, call shop-reply ตอบลูกค้า..." : ids stay in usedNotes, people read names */
const projectNamesLine = (agent: Agent, notes: ScopedNote[]) => {
  const names = [...new Map(notes.map((n) => [n.project, n.projectName])).entries()].map(([id, name]) => `${id} = ${name}`);
  return agent.parts['project-names'].replace('{names}', () => names.join('; '));
};

const ASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'usedNotes', 'found'],
  properties: { answer: { type: 'string' }, usedNotes: { type: 'array', items: { type: 'string' } }, found: { type: 'boolean' } },
};

/** the words of one question to Brain, the same for whoever asks and in the Playground of the app's owner (appAgents/tries.ts) */
export function brainAskWords(agent: Agent, x: { question: string; sent: ScopedNote[]; scope: string; history?: { question: string; answer: string }[] }) {
  const history = x.history ?? [], prompt = [
    history.length ? fence('history', history.map((h) => `ถาม: ${h.question}\nตอบ: ${h.answer}`).join('\n\n')) : '',
    fence('notes', x.sent.map((n) => `### ${n.key}\n${n.body}`).join('\n\n')),
    fence('question', x.question),
  ].filter(Boolean).join('\n\n');
  return { purpose: 'brain-ask' as const, system: [agent.parts.system, ...(x.scope === 'all' ? [agent.parts['all-projects']] : []), projectNamesLine(agent, x.sent)].join(' '), prompt, schema: ASK_SCHEMA };
}

/**
 * The notes the AI says it used must be among the notes it was sent; anything else is dropped, not trusted.
 * "project/name" is expected; a bare name counts only when exactly one sent note has that name.
 */
export function checkCitations(used: unknown, sent: ScopedNote[]): { kept: string[]; dropped: string[] } {
  const names = Array.isArray(used) ? [...new Set(used.map(String))] : [];
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const name of names) {
    const exact = sent.find((n) => n.key === name);
    const bare = sent.filter((n) => n.name === name);
    const match = exact ?? (bare.length === 1 ? bare[0] : undefined);
    if (match) { if (!kept.includes(match.key)) kept.push(match.key); } else dropped.push(name);
  }
  return { kept, dropped };
}

export const isFollowUp = (question: string): boolean => /^(แล้ว|ถ้า|และ)/.test(question) || /ล่ะ\s*[?？]?$/.test(question);
