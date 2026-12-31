// Practising on Brain: the AI asks one question from a note, the person answers in their own words,
// and the AI says what is right, missing and wrong, naming the notes. The AI reads; nothing here writes to Brain.
import type { Agent } from './appAgents/shelf.ts';
import { type ScopedNote } from './brainScope.ts';
import { fence } from './checks.ts';
import { recordedKeys } from './llm.ts';

const QUIZ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['question', 'keyPoints', 'usedNotes'],
  properties: { question: { type: 'string' }, keyPoints: { type: 'array', items: { type: 'string' } }, usedNotes: { type: 'array', items: { type: 'string' } } },
};

const GRADE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'right', 'missing', 'wrong', 'usedNotes'],
  properties: {
    verdict: { type: 'string', enum: ['right', 'partly', 'wrong'] },
    right: { type: 'array', items: { type: 'string' } },
    missing: { type: 'array', items: { type: 'string' } },
    wrong: { type: 'array', items: { type: 'string' } },
    usedNotes: { type: 'array', items: { type: 'string' } },
  },
};

const notesBlock = (sent: ScopedNote[]) => fence('notes', sent.map((n) => `### ${n.key}\n${n.body}`).join('\n\n'));

/** the words of the two questions of a quiz, the same for a person who practises and in the Playground of the app's owner (appAgents/tries.ts) */
export const quizWords = (agent: Agent, sent: ScopedNote[]) => ({ purpose: 'brain-quiz' as const, system: agent.parts.ask, prompt: notesBlock(sent), schema: QUIZ_SCHEMA });
export const gradeWords = (agent: Agent, x: { sent: ScopedNote[]; question: string; keyPoints: string[]; answer: string }) => ({ purpose: 'brain-grade' as const, system: agent.parts.grade, schema: GRADE_SCHEMA,
  prompt: [notesBlock(x.sent), fence('question', x.question), fence('key_points', x.keyPoints.join('\n')), fence('person_answer', x.answer)].join('\n\n') });

export const verdictText = (v: string): string => ({ right: 'ถูก', partly: 'ถูกบางส่วน', wrong: 'ยังไม่ถูก' } as Record<string, string>)[v] ?? v;
