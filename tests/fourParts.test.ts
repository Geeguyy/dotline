// Gate B 1 (lab-link): talk, generate, validate and repair are apart in code and in the trace. Blockers the agent can mend go back to the agent that made them, at most two rounds, inside the calls of the run;
// a round that makes the draft worse is not taken; what is left stays named for the person.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withCode } from '../server/appAgents/shelf.ts';
import { runArchitect, type Run } from '../server/architect/runtime.ts';
import type { AskRequest, AskResult } from '../server/ai/types.ts';

const NO = { orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: true, least: 1, most: 60, notEnd: [], how: '<=', table: '', key: '' }, put: 'answer', outputs: [] };
const SPEC = { id: 'probe', name: 'probe', purpose: 'p', inputs: [{ id: 'clip', name: 'clip', about: '', must: true, kind: 'video' }], outputs: [{ id: 'length_s', name: 'length', about: '', kind: 'number' }], programs: [], packages: [], seconds: 60, why: 'w' };
const BASE = { result: 'draft', questions: [], cannot: [], left: [], name: 'n', summary: 'Two steps.', notes: [], outputs: [], fields: [{ name: 'Clip', kind: 'file', must: true, help: '', options: [], accept: 'video' }, { name: 'Note', kind: 'long', must: false, help: '', options: [], accept: '' }], cases: [{ name: 'usual', given: ['', 'short'], must: ['ok'], never: [], want: 'pass' }],
  requirements: { goal: 'g', constraints: [], inputs: ['clip'], outputs: ['answer'] },
  steps: [{ ...NO, name: 'Probe', kind: 'tool', where: 'app', tool: 'wanted:probe', with: [{ input: 'clip', from: 'field:Clip' }], put: 'facts' }, { ...NO, name: 'Say it', kind: 'ai', where: 'app', orders: 'Say the length.', thai: 'บอกความยาว' }] };
const BLOCKED = { ...BASE, wanted: [] }, MENDED = { ...BASE, wanted: [SPEC] }, WORSE = { ...BASE, wanted: [], steps: [{ ...NO, name: 'x', kind: 'nothing' }] };
const run = (more: Partial<Run> = {}): Run => ({ mode: 'live', agent: withCode('architect'), name: 'Architect', set: 1, filled: {}, calls: 3, draft: null, brief: 'b', said: [], have: [], departments: [], notes: [], ...more });
async function go(answers: object[], more: Partial<Run> = {}) {
  const sent: AskRequest[] = [], lines: { name: string; state: string; output?: string | null }[] = [];
  const trace = { add: (s: any) => (lines.push(s), lines.length), end: () => {} } as any;
  const ran = await runArchitect(run(more), { trace, ask: async (_a, r) => { sent.push(r); return { answer: answers[Math.min(sent.length - 1, answers.length - 1)], tokensIn: 1, tokensOut: 1, ms: 1, mode: 'stand-in', model: '', sent: { system: r.system, prompt: r.prompt } } as unknown as AskResult; } });
  return { ran: ran as any, sent, lines };
}

test('repair: a missing tool spec goes back to the Architect, with its draft and the blockers; the mended draft is taken', async () => {
  const { ran, sent, lines } = await go([BLOCKED, MENDED], { repairs: 2 });
  assert.equal(sent.length, 2);
  assert.match(sent[1].prompt, /<blockers>[\s\S]*missing-tool-definition s1/); assert.match(sent[1].prompt, /<draft>/);
  assert.equal((sent[1] as any).agent.slot, 'repair');
  assert.deepEqual(ran.drafted.blockers.filter((b: any) => b.for === 'agent'), []);
  assert.deepEqual(ran.drafted.repaired, [{ round: 1, before: 1, after: 0, taken: true }]);
  assert.deepEqual(lines.map((l: any) => `${l.kind} ${l.name}`).filter((n) => /อ่านแบบฟอร์มเป็นร่าง|repair|architect/.test(n)), ['agent architect', 'check อ่านแบบฟอร์มเป็นร่าง', 'agent repair', 'check repair'], 'generate, validate, repair: each a line of its own');
  assert.ok(ran.drafted.blockers.some((b: any) => b.code === 'tool-wanted' && b.for === 'person'), 'what is the person\'s is left, named');
});

test('repair: at most two rounds, never past the calls of the run; a worse answer is not taken; none asked for: the run of before', async () => {
  const MORE = { ...BASE, wanted: [], steps: [...BASE.steps, { ...NO, name: 'Probe again', kind: 'tool', where: 'app', tool: 'wanted:other', with: [], put: 'facts' }] };
  assert.equal((await go([MORE, BLOCKED, MENDED, MENDED], { repairs: 5, calls: 9 })).sent.length, 3, 'two rounds at most');
  assert.equal((await go([BLOCKED, BLOCKED, BLOCKED], { repairs: 2, calls: 9 })).sent.length, 2, 'a round that mends nothing ends the rounds');
  const sim = await go([BLOCKED], { repairs: 2, mode: 'simulated' });
  assert.equal(sim.sent.length, 1); assert.match(sim.lines.find((l) => l.name === 'repair')!.output!, /ตัวแทนในเครื่องแก้ร่างไม่ได้/);
  const tight = await go([BLOCKED, MENDED], { repairs: 2, calls: 1 });
  assert.equal(tight.sent.length, 1, 'no call past the calls of the run'); assert.ok(tight.lines.some((l) => l.name === 'repair' && l.state === 'skipped'));
  const worse = await go([BLOCKED, WORSE], { repairs: 2 });
  assert.equal(worse.ran.drafted.steps.length, 2, 'the draft before stays'); assert.equal(worse.ran.drafted.repaired[0].taken, false);
  const none = await go([BLOCKED]);
  assert.equal(none.sent.length, 1); assert.equal(none.ran.drafted.repaired, undefined);
});

test('talk: questions are a part of their own in the trace, and those past three are named', async () => {
  const { ran, lines } = await go([{ ...BASE, result: 'ask', questions: ['q1', 'q2', 'q3', 'q4'] }], { repairs: 2 });
  assert.deepEqual([ran.drafted.result, ran.drafted.questions.length, ran.drafted.notAsked], ['ask', 3, ['q4']]);
  assert.match(lines.find((l) => l.name === 'talk')!.output!, /ยังไม่ได้ถาม 1 ข้อ/);
});
