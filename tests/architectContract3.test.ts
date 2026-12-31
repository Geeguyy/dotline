// Contract 3 of the Architect (lab-link DECISIONS.md): the answer names what the workflow gives out, and a typed output of a step the person's own AI does is a source for later steps. Answers of contracts 1 and 2 are still read.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { aboutOf } from '../server/appAgents/shelf.ts';
import { BUILT_TOOLS, readAnswer, SCHEMA } from '../server/architect/draft.ts';
import { layFiles, startTestApp, type Client } from './helpers.ts';

const NO = { orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: true, least: 1, most: 60, notEnd: [], how: '<=', table: '', key: '' }, put: 'answer', outputs: [] };
const BASE = { result: 'draft', questions: [], cannot: [], left: [], name: 'n', summary: 'Two steps.', notes: [], wanted: [], fields: [{ name: 'Words', kind: 'long', must: true, help: '', options: [], accept: '' }], cases: [{ name: 'usual', given: ['a'], must: ['b'], never: [], want: 'pass' }],
  requirements: { goal: 'g', constraints: [], inputs: ['words'], outputs: ['Plan', 'Count'] },
  steps: [{ ...NO, name: 'Plan it', kind: 'ai', where: 'client', orders: 'Plan.', thai: 'วางแผน', outputs: [{ id: 'plan_json', name: 'Plan', kind: 'json' }] }, { ...NO, name: 'Count', kind: 'tool', where: 'app', tool: 'text-rule', with: [{ input: 'text', from: 'fact:Plan' }] }] };

test('the role says contract 3 and still reads 1 and 2; the form asks for the outputs of the workflow', () => {
  assert.deepEqual([aboutOf('architect')!.contract, aboutOf('architect')!.older], [3, [1, 2]]);
  assert.ok((SCHEMA.required as string[]).includes('outputs'));
});

test('outputs of the workflow are read, bound by name, and held against the requirements; a client step output feeds a later step', () => {
  const d = readAnswer({ ...BASE, outputs: [{ id: 'plan', name: 'Plan', kind: 'json', from: 'fact:Plan' }, { id: 'count', name: 'Count', kind: 'text', from: 'answer' }] }, BUILT_TOOLS);
  if (d.result !== 'draft') return assert.fail(d.result);
  assert.deepEqual(d.outputs, [{ id: 'plan', name: 'Plan', kind: 'json', from: 'fact:plan_json' }, { id: 'count', name: 'Count', kind: 'text', from: 'answer' }]);
  assert.equal((d.steps[1] as any).with.text, 'fact:plan_json', 'the later step reads the client output by its id');
  assert.deepEqual(d.blockers.map((b) => b.code), [], JSON.stringify(d.blockers));
  const short = readAnswer({ ...BASE, outputs: [{ id: 'plan', name: 'Plan', kind: 'json', from: 'fact:nothing' }] }, BUILT_TOOLS);
  if (short.result !== 'draft') return assert.fail();
  assert.deepEqual(short.blockers.map((b) => b.code).sort(), ['incomplete-workflow', 'output-unsourced']);
});

test('an answer of contract 2 (no outputs) is read as before', () => {
  const { outputs: _o, ...old } = { ...BASE, outputs: [] };
  const d = readAnswer({ ...old, requirements: { ...BASE.requirements, outputs: ['Count'] } }, BUILT_TOOLS);
  if (d.result !== 'draft') return assert.fail();
  assert.deepEqual([d.outputs, d.state], [[], 'ready']);
});

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, id = '';
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); maker = await app.login('builder2'); id = (await maker.post('/api/projects', { name: 'สัญญา 3', about: 'x', from: 'draft' })).data.id; });
after(async () => { await app.stop(); });

test('a kept draft keeps what a client step gives and its declared outputs; a later step that reads it lacks nothing', async () => {
  const d = readAnswer({ ...BASE, outputs: [{ id: 'plan', name: 'Plan', kind: 'json', from: 'fact:Plan' }] }, BUILT_TOOLS);
  if (d.result !== 'draft') return assert.fail();
  await layFiles(maker, id, { 'draft/flow.json': { steps: d.steps, outputs: d.outputs }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases } });
  const page = (await maker.in(id).get('/api/draft')).data;
  assert.ok(!page.lacks.some((l: any) => /plan_json/.test(l.words)), JSON.stringify(page.lacks));
  const bad = await layFiles(maker, id, { 'draft/flow.json': { steps: d.steps, outputs: [{ id: 'plan', name: 'Plan', from: 'fact:gone' }] } }).then(() => maker.in(id).get('/api/draft'));
  assert.ok(bad.data.lacks.some((l: any) => l.code === 'output-unsourced'));
});
