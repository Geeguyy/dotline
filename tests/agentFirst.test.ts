// Agent-first, part 1: the four things that failed when a headline checker was made (brief of 28 Dec 2026), each a test that failed before it was mended,
// and the story of the brief through the API: the Architect's draft is bound to the form, and its cases pass.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { architectAsk, shapeOf } from '../server/architect/draft.ts';
import { withCode } from '../server/appAgents/shelf.ts';
import { builtIn } from '../server/steps/builtIn.ts';
import { fakeAi, layFiles, startTestApp, type Client } from './helpers.ts';

export const HEADLINE = 'Headline checker: trim the input; 1–60 characters PASS, empty or >60 FAIL; return count and reason.';
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, id = '', mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); maker = await app.login('builder2'); id = ok(await maker.post('/api/projects', { name: 'หัวข้อข่าว', about: 'x', from: 'draft' })).id; mine = maker.in(id); });
after(async () => { await app.stop(); });
const field = { id: 'f1', name: 'Headline', kind: 'text', must: false };

test('1 · the Architect is asked on the owner\'s account; without one the page is told why, and the stand-in answers only when it is asked for by name', async () => {
  const no = await mine.post('/api/architect/draft', { brief: HEADLINE });
  assert.equal(no.status, 409, 'never a quiet fall to the stand-in'); assert.equal(no.data.standIn, true); assert.match(no.data.error, /AI จริง/);
  assert.equal(ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true })).mode, 'stand-in');
  const was = app.context.llm, ai = fakeAi(app, () => ({ result: 'ask', questions: ['ช่องว่างนับเป็นตัวอักษรไหม'], cannot: [], left: [], name: '', summary: '', steps: [], fields: [], cases: [], notes: [], requirements: { goal: '', constraints: [], inputs: [], outputs: [] }, wanted: [] }));
  app.context.llm = { ...app.context.llm, status: async () => ({ ok: true as const }) };
  try { const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE })); assert.equal(d.result, 'ask'); assert.notEqual(d.mode, 'stand-in'); } finally { ai.restore(); app.context.llm = was; }
  assert.equal(ai.sent[0].route?.way, 'account'); assert.match(ai.sent[0].prompt, /text-rule/, 'the tools of the project are in the question');
});

test('2 · a check reads what its step says: a field of the form, not an empty draft; a check of an answer that nothing has made is a lack that names the mend', async () => {
  await layFiles(maker, id, { 'draft/form.json': { fields: [field] }, 'draft/flow.json': { steps: [{ id: 's1', name: 'ตรวจความยาว', who: 'code', kind: 'check', from: 'field:f1', check: [{ rule: 'length', max: 60 }] }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'ว่าง', given: '', input: { f1: '' }, empty: true, expect: 'x', off: null }] } });
  assert.deepEqual(ok(await mine.get('/api/draft')).lacks, []);
  const long = ok(await mine.post('/api/draft/try', { input: { f1: 'ก'.repeat(61) } })), short = ok(await mine.post('/api/draft/try', { input: { f1: 'ก'.repeat(60) } }));
  assert.equal(long.steps[0].ok, false, JSON.stringify(long.steps[0])); assert.match(long.steps[0].input ?? '', /Headline/, 'it says what it read');
  assert.equal(short.steps[0].ok, true);
  await layFiles(maker, id, { 'draft/flow.json': { steps: [{ id: 's1', name: 'ตรวจความยาว', who: 'code', kind: 'check', check: [{ rule: 'length', max: 60 }] }] } });
  const lacks = ok(await mine.get('/api/draft')).lacks.map((l: any) => l.words).join(' · ');
  assert.match(lacks, /ยังไม่มีขั้นไหนก่อนหน้าที่ให้คำตอบ/); assert.match(lacks, /Headline/, 'it names what could be read instead');
  await layFiles(maker, id, { 'draft/flow.json': { steps: [{ id: 's1', name: 'นับ', who: 'code', kind: 'tool', tool: 'text-rule', with: { text: 'fact:ไม่มี' }, set: { trim: true, least: 1, most: 60 }, put: 'answer' }] } });
  assert.match(ok(await mine.get('/api/draft')).lacks.map((l: any) => l.words).join(' · '), /มาจากไหน|ไม่มีขั้นไหน/);
});

test('3 · an empty input can be a case and a job: a field may stay empty, a case may hold an empty value on purpose and says so', async () => {
  const s = shapeOf({ name: 'n', summary: '', left: [], notes: [], fields: [{ name: 'Headline', kind: 'text', must: false, help: '', options: [] }], steps: [{ name: 'นับ', kind: 'ai', orders: 'Count.', thai: 'นับ', rules: [], asks: [], sorts: [], fails: 'stop', answer: '' }],
    cases: [{ name: 'ว่าง', given: [''], must: ['Result: FAIL'], never: [], want: 'pass' }, { name: 'ปกติ', given: ['ข่าวดี'], must: ['Result: PASS'], never: [], want: 'pass' }] });
  assert.equal(s.fields[0].must, false, 'the brief said that empty is a case'); assert.deepEqual(s.cases.map((c: any) => [c.name, c.input, c.empty ?? false]), [['ว่าง', { f1: '' }, true], ['ปกติ', { f1: 'ข่าวดี' }, false]]);
});

test('4 · PASS or FAIL is a result, not a broken step; the Architect\'s form has tool steps', () => {
  const t = builtIn('text-rule')!, set = { trim: true, least: 1, most: 60 }, got = (text: string) => t.run({ text }, set);
  assert.deepEqual(got(`  ${'ก'.repeat(60)}  `).lines.slice(0, 2), [['Result', 'PASS'], ['Characters', '60']]);
  const over = got('ก'.repeat(61)); assert.equal(over.ok, true); assert.deepEqual(over.lines.slice(0, 2), [['Result', 'FAIL'], ['Characters', '61']]); assert.match(over.lines[2][1], /61.*60/);
  assert.deepEqual(got('   ').lines.slice(0, 2), [['Result', 'FAIL'], ['Characters', '0']]);
  const form = architectAsk(withCode('architect'), HEADLINE, [], [], []).schema as any;
  assert.ok(form.properties.steps.items.properties.kind.enum.includes('tool')); assert.ok(form.properties.steps.items.properties.from && form.properties.wanted && form.properties.requirements);
});

test('the story through the API: from the brief alone, the draft\'s code node is bound to the form\'s field, and the four cases pass with count and reason', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true }));
  assert.equal(d.result, 'draft'); const node = d.steps.find((s: any) => s.kind === 'tool');
  assert.deepEqual([node?.tool, node?.with, d.fields[0].must], ['text-rule', { text: 'field:f1' }, false]);
  assert.deepEqual(d.cases.map((c: any) => c.input.f1.length), [0, 60, 61, 64]);
  await layFiles(maker, id, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases } });
  assert.deepEqual(ok(await mine.get('/api/draft')).lacks, []);
  const t = ok(await mine.post('/api/draft/test')); assert.equal(`${t.right}/${t.total}`, '4/4', JSON.stringify(t.results).slice(0, 800));
  const one = ok(await mine.post('/api/draft/try', { input: { f1: 'ก'.repeat(61) } })); assert.match(one.draft, /Result: FAIL\nCharacters: 61\nReason: /);
});

test('a change by chat: the same agent is asked about the draft as the page holds it; code checks each operation, lays them on a copy and says what changed; nothing is written', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true })), draft = { steps: d.steps, fields: d.fields, cases: d.cases };
  await layFiles(maker, id, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases } });
  const no = await mine.post('/api/architect/change', { draft, words: 'also fail when the headline ends with a full stop' }); assert.equal(no.status, 409); assert.equal(no.data.standIn, true);
  const c = ok(await mine.post('/api/architect/change', { draft, words: 'also fail when the headline ends with a full stop', simulated: true }));
  assert.equal(c.result, 'change'); assert.equal(c.rows.length, 1); assert.match(c.rows[0].words, /notEnd: ไม่มี → \["\."\]/); assert.deepEqual(c.draft.steps[0].set.notEnd, ['.']); assert.equal(c.draft.steps[0].with.text, 'field:f1', 'still bound to the field');
  assert.deepEqual(ok(await mine.get(`/api/project-files/${id}`)).files['draft/flow.json'].value.steps[0].set.notEnd, undefined, 'nothing was written');
  const again = ok(await mine.post('/api/architect/lay', { draft, ops: c.ops })); assert.deepEqual(again.draft, c.draft, 'Apply lays the same by code alone');
  const cannot = ok(await mine.post('/api/architect/change', { draft, words: 'translate the headline to French', simulated: true })); assert.equal(cannot.result, 'cannot'); assert.ok(cannot.cannot.length && cannot.say);
  // a real one is asked on the account, with the draft and what was said
  const was = app.context.llm, ai = fakeAi(app, () => ({ result: 'ask', say: '', questions: ['จุดแบบไหน'], cannot: [], ops: [], wanted: [] })); app.context.llm = { ...app.context.llm, status: async () => ({ ok: true as const }) };
  try { assert.equal(ok(await mine.post('/api/architect/change', { draft, words: 'ends with a dot', step: 's1', failures: [{ id: 'C-3', name: 'x', why: 'ไม่มีคำว่า FAIL' }] })).result, 'ask'); } finally { ai.restore(); app.context.llm = was; }
  assert.deepEqual([ai.sent[0].route?.way, ai.sent[0].purpose], ['account', 'architect-change']); assert.match(ai.sent[0].prompt, /field:Headline[\s\S]*The chosen step: s1[\s\S]*<failed>/);
});

test('what a case expects is guarded: from a failure code refuses to change it; otherwise it stands on its own line and is laid only when ticked', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true })), draft = { steps: d.steps, fields: d.fields, cases: d.cases };
  const ops = [{ op: 'change-case', target: 'C-3', case: { name: '61 ตัวอักษร', given: ['x'.repeat(61)], must: ['Result: PASS'], never: [], want: 'pass' } }, { op: 'add-case', case: { name: 'จุดท้าย', given: ['ข่าวดี.'], must: ['Result: FAIL'], never: [], want: 'pass' } }];
  const from = ok(await mine.post('/api/architect/lay', { draft, ops, fromFailure: true, ticked: [0] }));
  assert.ok(from.rows[0].refused && from.rows[0].guard); assert.equal(from.draft.cases.find((c: any) => c.id === 'C-3').expect, 'Result: FAIL'); assert.equal(from.draft.cases.length, 5, 'the new case is laid');
  const plain = ok(await mine.post('/api/architect/lay', { draft, ops }));
  assert.deepEqual([plain.rows[0].guard, plain.rows[0].refused], [true, null]); assert.equal(plain.draft.cases.find((c: any) => c.id === 'C-3').expect, 'Result: FAIL', 'not ticked: not laid');
  assert.equal(ok(await mine.post('/api/architect/lay', { draft, ops, ticked: [0] })).draft.cases.find((c: any) => c.id === 'C-3').expect, 'Result: PASS');
  const bad = ok(await mine.post('/api/architect/lay', { draft, ops: [{ op: 'add-step', after: '', step: { name: 'ตรวจ', kind: 'check', rules: [{ rule: 'length', max: 10 }], from: 'answer' } }, { op: 'move-step', target: 's2', after: '' }] }));
  assert.match(bad.lacks.join(' '), /ยังไม่มีขั้นไหนก่อนหน้าที่ให้คำตอบ/, 'the same validator as a draft');
});
