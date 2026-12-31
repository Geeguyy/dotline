// What an answer of a comparison is worth, the same rule for all three ways. Code looks first: the words a case needs or forbids, the banned words and the length of the new version. Only what code lets
// through is read by an AI, and that AI is never the model that wrote the answers. What neither can say is "none", never a pass.
import { ofAgent, withCode } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { fence, policyText } from '../checks.ts';
import type { AskResult, Llm, Route } from '../llm.ts';
import type { TestCase } from '../project.ts';
import type { MadeStep } from '../steps/made.ts';
import type { Version } from '../versions.ts';

export type Verdict = 'right' | 'wrong' | 'none' | 'broke' | 'skip';
/** one question of the set. held: chosen by the admin and kept from the builder */
export type Asked = { id: string; name: string; held: boolean; message: string; input: Record<string, string>; must: string[]; not: string[]; expect: TestCase['expect']; step?: 'info' | 'risk'; mark?: string; important?: boolean };
/** what one way gave. asking: it asked back · risk: how it sorted the message · failed: its own checks said no, or it stopped by its own rules */
export type Given = { answer: string; asking: string[]; risk: 'normal' | 'high' | null; marks: string[]; failed: string | null; bare: boolean };

export const rulesOf = (version: Version): string => (version.form ? (version.flow!.steps as MadeStep[]).flatMap((s) => (s.rules ?? []).flatMap((r) => (r.rule === 'ai-reads' ? [r.text] : []))).join('\n') : version.config.aiCheck ? version.config.aiRule : '');

const SCHEMA = { type: 'object', additionalProperties: false, required: ['result', 'reason'], properties: { result: { type: 'string', enum: ['pass', 'flagged'] }, reason: { type: 'string', description: 'one short Thai sentence naming the words that decided it' } } };
export async function byAi(llm: Llm, c: Asked, g: Given, next: Version, judge: { model: string; route: Route }, agent: Agent = withCode('judge')): Promise<{ verdict: Verdict; why: string; ask: AskResult }> {
  const rule = rulesOf(next) || agent.parts['compare-rule'];
  const ask = await llm.ask({ purpose: 'judge', ...ofAgent(agent, { model: judge.model }), system: agent.parts.compare, prompt: [fence('rule', rule), fence('policy', policyText(next.notes)), fence('customer', c.message), fence('reply', g.answer), agent.parts['compare-end']].join('\n\n'), schema: SCHEMA, route: judge.route, recordKey: '', recordedDir: '' });
  const said = ask.answer.result;
  return { verdict: said === 'pass' ? 'right' : said === 'flagged' ? 'wrong' : 'none', why: String(ask.answer.reason ?? '') || 'AI ที่ตรวจไม่ได้บอกเหตุผล', ask };
}
