// The Tool Builder and the Tool Evaluator behind the seam of the core (server/made/agents.ts): bounded questions, each in the trace with agent, version, model, time and tokens; the Evaluator's question holds
// neither code nor the Builder's tests, shown on the question itself; failures go back to the Builder as given, expected and got, and a repair keeps the tests. No AI is asked: answers are given here, or the
// stand-in of the app answers by code and says simulated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { AskRequest } from '../server/ai/types.ts';
import { BUILDER, EVALUATOR, MOST_ASKS, writeTests, writeTool, readTests, specOnly } from '../server/made/agents.ts';
import { specOf, type Proposal, type TraceLike } from '../server/made/spec.ts';
import { inboxDir, packs } from '../server/appAgents/inbox.ts';
import { aboutOf, printOf, withCode } from '../server/appAgents/shelf.ts';
import { fakeAi, projectOf, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); });
after(async () => { await app.stop(); });

const CASES = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'agents', 'tool-builder', 'cases.json'), 'utf8')).cases;
const SECRET = 'CODE_NOBODY_ELSE_MAY_READ', THEIRS = 'A_TEST_ONLY_THE_BUILDER_WROTE';
const SPEC: Proposal = { ...CASES[0].spec, code: `def run(inputs, files, out):\n    return {"words": 0, "sentences": 0}  # ${SECRET}\n`, tests: [{ id: 'b1', name: THEIRS, by: 'builder', given: { text: 'a b' }, expect: [{ of: 'words', is: 'equals', value: 2 }] }] };
const REQUIREMENT = 'A teacher pastes a paragraph; we need its words and sentences.';
/** a trace that keeps what was said into it */
function traced(): TraceLike & { rows: Record<string, any>[] } { const rows: Record<string, any>[] = []; return { rows, add: (s) => { rows.push({ ...s }); return rows.length - 1; }, end: (seq, patch) => { Object.assign(rows[seq], patch); } }; }
const user = () => app.context.db.prepare('SELECT id, username, display_name AS displayName, role, company_id AS companyId, active FROM users WHERE username = ?').get('builder') as any;
/** the account of the app as if it could be asked, a user in hand; the answers are those given here, one after another */
async function live<T>(answers: Record<string, unknown>[], work: (context: any) => Promise<T>): Promise<{ got: T; sent: AskRequest[] }> {
  let n = 0; const ai = fakeAi(app, () => answers[Math.min(n++, answers.length - 1)]), was = app.context.llm;
  app.context.llm = { ...app.context.llm, made: { brand: 'claude', way: 'account' }, status: async () => ({ ok: true as const }) } as never;
  try { return { got: await work({ ...app.context, project: projectOf(app), user: user() }), sent: ai.sent }; } finally { app.context.llm = was; ai.restore(); }
}
const T = (sort: string, given: object, expect: object[]) => ({ sort, name: `${sort} case`, given: { text: '', ...given }, expect: expect.map((e) => ({ value: '', within: 0, ...e })) });
const GOOD = [T('usual', { text: 'One two. Three!' }, [{ of: 'words', is: 'equals', value: '3' }, { of: 'sentences', is: 'equals', value: '2' }]), T('edge', { text: 'x' }, [{ of: 'words', is: 'equals', value: '1' }]), T('wrong', {}, [{ of: 'error', is: 'fails' }])];

test('the Evaluator is asked from purpose, inputs, outputs and the requirement alone: no code and no test of the Builder stands in its question, whatever the caller passes', async () => {
  const trace = traced(), { got, sent } = await live([{ tests: GOOD }], (c) => writeTests(c, { spec: SPEC as any, requirement: REQUIREMENT }, trace));
  const q = sent[0], all = JSON.stringify([q.system, q.prompt, q.schema]);
  assert.equal(q.purpose, EVALUATOR); assert.ok(!all.includes(SECRET) && !all.includes(THEIRS) && !all.includes('def run'), 'the question itself holds neither');
  assert.ok(q.prompt.includes(SPEC.purpose) && q.prompt.includes(REQUIREMENT));
  assert.deepEqual(got.tests.map((t) => [t.id, t.by, t.name.split(':')[0]]), [['e1', 'evaluator', 'usual'], ['e2', 'evaluator', 'edge'], ['e3', 'evaluator', 'wrong']]);
  assert.deepEqual(got.tests[0].expect, [{ of: 'words', is: 'equals', value: 3 }, { of: 'sentences', is: 'equals', value: 2 }]);
  assert.equal(got.simulated, undefined, 'answered on the account, not by the stand-in');
  const row = trace.rows[0]; assert.deepEqual([row.kind, row.agent, row.version, row.model, row.evidence, row.state, row.tokensIn, row.tokensOut, typeof row.ms], ['agent', EVALUATOR, 1, 'claude-sonnet-5-6', 'live', 'done', 100, 20, 'number']);
});

test('a form that is not right is told back once, then the agent is stopped with the words: at most two questions; tests without a wrong input that fails are not enough', async () => {
  const trace = traced(), { got, sent } = await live([{ tests: GOOD.slice(0, 2) }, { tests: GOOD }], (c) => writeTests(c, { spec: SPEC as any, requirement: REQUIREMENT }, trace));
  assert.equal(sent.length, 2); assert.match(sent[1].prompt, /<again>[\s\S]*no test of the sort wrong/); assert.equal(got.tests.length, 3);
  assert.deepEqual(trace.rows.map((r) => [r.state, r.error ?? null]), [['failed', 'there is no test of the sort wrong'], ['done', null]]);
  const never = await live([{ tests: [T('usual', { text: 'a' }, [{ of: 'nothing', is: 'equals', value: '1' }])] }], (c) => writeTests(c, { spec: SPEC as any, requirement: REQUIREMENT }, traced()).then(() => 'answered', (e) => e.message));
  assert.equal(never.sent.length, MOST_ASKS); assert.match(never.got as string, /Tool Evaluator ตอบไม่ตรงแบบ 2 ครั้ง จึงหยุด: .*nothing/);
});

test('words that a test looks for stay words when they read as a number; only the quotes of JSON text come off', () => {
  const out = SPEC.outputs[0].id, read = (value: string) => readTests([T('usual', { text: 'a' }, [{ of: out, is: 'contains', value }])], specOnly(SPEC as any), 'builder');
  for (const [given, kept] of [['0.30', '0.30'], ['"0.30"', '0.30'], ['two words', 'two words'], ['[1]', '[1]']]) { const r = read(given); assert.equal(r.wrong, null); assert.equal(r.tests[0].expect[0].value, kept); }
});

test('the Builder writes code and tests; failures go back to it as given, expected and got, with the code before; in a repair its tests stay as they were', async () => {
  const code = 'def run(inputs, files, out):\n    t = inputs.get("text")\n    if not t:\n        raise ValueError("text is missing")\n    return {"words": len(t.split()), "sentences": sum(t.count(c) for c in ".!?")}\n';
  const first = await live([{ code, tests: GOOD, notes: '' }], (c) => writeTool(c, { spec: { ...SPEC, code: undefined, tests: [] }, requirement: REQUIREMENT }, traced()));
  assert.equal(first.sent[0].purpose, BUILDER); assert.equal(first.got.code, code); assert.deepEqual(first.got.tests.map((t) => [t.id, t.by]), [['b1', 'builder'], ['b2', 'builder'], ['b3', 'builder']]);
  assert.equal(specOf({ ...SPEC, code: first.got.code, tests: first.got.tests }, 'must').wrong, null, 'a whole spec stands with what it wrote');
  const failures = [{ test: 'e1', name: 'usual case', given: { text: 'One two. Three!' }, expected: 'sentences equals 2', got: 'sentences = 3' }];
  const repair = await live([{ code: code.replace('".!?"', '"!?."'), tests: [T('usual', { text: 'z' }, [{ of: 'words', is: 'equals', value: '9' }])], notes: '' }], (c) => writeTool(c, { spec: { ...SPEC, code, tests: first.got.tests }, requirement: REQUIREMENT, failures, before: code }, traced()));
  assert.match(repair.sent[0].prompt, /<before>\ndef run[\s\S]*<failed>\ne1 usual case\n {2}given: \{"text":"One two\. Three!"\}\n {2}expected: sentences equals 2\n {2}got: sentences = 3/);
  assert.deepEqual(repair.got.tests, first.got.tests, 'a repair changes code, never a test');
});

test('the stand-in answers by code and says simulated: its code refuses plainly, its tests come from the kinds alone; a real question needs to know who pressed', async () => {
  const context = { ...app.context, project: projectOf(app) }, trace = traced();
  const built = await writeTool(context, { spec: { ...CASES[2].spec, tests: [] }, requirement: CASES[2].requirement }, trace), tested = await writeTests(context, { spec: CASES[2].spec, requirement: CASES[2].requirement }, trace);
  assert.deepEqual([built.simulated, tested.simulated], [true, true]); assert.match(built.code, /not by an AI[\s\S]*raise ValueError/);
  assert.deepEqual(tested.tests.map((t) => [t.name.split(':')[0], Object.keys(t.given)]), [['usual', ['recording']], ['edge', ['recording']], ['wrong', []]]);
  assert.deepEqual(tested.tests[0].given.recording, { make: 'video', seconds: 2 });
  assert.deepEqual(trace.rows.map((r) => [r.agent, r.evidence, r.model]), [[BUILDER, 'simulated', null], [EVALUATOR, 'simulated', null]]);
  const ai = fakeAi(app, () => ({})), was = app.context.llm; app.context.llm = { ...app.context.llm, made: { brand: 'claude', way: 'account' } } as never;
  try { await assert.rejects(writeTests({ ...app.context, project: projectOf(app) } as never, { spec: CASES[0].spec, requirement: '' }, traced()), /รู้ว่าใครกด/); assert.equal(ai.sent.length, 0); } finally { app.context.llm = was; ai.restore(); }
});

test('both are app agents like the others: versions with orders and a print, cases, a Playground sheet, and a version 2 comes in by the same package', async () => {
  for (const id of [BUILDER, EVALUATOR]) {
    const a = withCode(id); assert.deepEqual([aboutOf(id)!.kind, a.version, a.contract, Object.keys(a.parts)], ['building', 1, 1, ['system']]); assert.match(printOf(a), /^[0-9a-f]{6}$/);
    for (const f of ['cases.json', 'try.json']) assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'agents', id, f)));
  }
  const at = path.join(inboxDir(app.context), 'tool-evaluator-2'), orders = '## part: system\nWrite tests from the spec alone.\n'; fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, 'orders.md'), orders);
  fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ format: 'touchstone.agent/1', agent: EVALUATOR, version: 2, contract: 1, base: { version: 1, print: printOf(withCode(EVALUATOR)) }, model: 'claude-sonnet-5-6', effort: 'medium', limits: { seconds: 120 }, changed: 'ตัวอย่างในเทส', files: [{ path: 'orders.md', sha256: (await import('node:crypto')).createHash('sha256').update(orders).digest('hex') }] }));
  const p = packs(app.context).find((x) => x.folder === 'tool-evaluator-2')!; fs.rmSync(at, { recursive: true });
  assert.deepEqual([p.whole, p.wrong, p.agent, p.version], [true, [], EVALUATOR, 2]);
});
