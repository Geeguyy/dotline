// Workflow first (lab-link Gate A, worker 3): the two answers recorded on 28 Dec (docs/lab-link/regression.json recorded_failures) replayed with made-up words of the same shape.
// Nothing the agent wrote vanishes: a step that does not fit stays, blocked, with what was written; every fault is named by a code; a list past its limit is a named refusal.
// And the form is no gate: a workflow with no form is built, checked, tested and approved as any other.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readAnswer, BUILT_TOOLS } from '../server/architect/draft.ts';
import { readChange, type ChangeOn } from '../server/architect/change.ts';
import { graphBlockers } from '../server/steps/bindings.ts';
import { layFiles, LEAVE, startTestApp, type Client } from './helpers.ts';

const REGRESSION = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'docs', 'lab-link', 'regression.json'), 'utf8')) as { recorded_failures: { run: string; faults: string[]; asked_steps?: number; agent_returned?: { steps: number } }[] };
const [FIRST, SECOND] = REGRESSION.recorded_failures;
const codes = (b: { code: string }[]) => [...new Set(b.map((x) => x.code))];
const NO_STEP = { orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: true, least: 1, most: 60, notEnd: [], how: '<=', table: '', key: '' }, put: 'facts', outputs: [] };
const step = (more: Record<string, unknown>) => ({ ...NO_STEP, where: 'app', ...more });
const port = (id: string, kind: string, must = true) => ({ id, name: id, about: `the ${id}`, must, kind });
const out = (id: string, kind: string) => ({ id, name: id, about: `the ${id}`, kind });
const spec = (id: string, inputs: object[], outputs: object[]) => ({ id, name: id.replace(/-/g, ' '), purpose: `does ${id}`, inputs, outputs, programs: [], packages: [], seconds: 60, why: 'nothing here does it' });

// ---------- the first: a whole workflow asked for, two steps came back, no tool spec, a summary of the whole ----------
const FIELDS = [
  { name: 'Source clip', kind: 'file', must: false, help: '', options: [], accept: 'video' },
  { name: 'Source sound', kind: 'file', must: false, help: '', options: [], accept: 'sound' },
  { name: 'Written words', kind: 'long', must: false, help: '', options: [], accept: '' },
  { name: 'Way of work', kind: 'choice', must: true, help: '', options: ['careful', 'quick'], accept: '' },
  { name: 'Kept spans', kind: 'long', must: false, help: '', options: [], accept: '' },
  { name: 'Earlier decisions', kind: 'long', must: false, help: '', options: [], accept: '' },
];
const FIRST_ANSWER = {
  result: 'draft', questions: [], cannot: [], name: 'Tidy the spoken words', notes: [], cases: [], wanted: [],
  summary: 'From a clip the client hears it, finds faults and plans the cuts; code checks the plan, a person decides, then it is rendered, checked and played whole. It stays blocked until the five proposed tools are built and registered.',
  left: ['The draft cannot run yet. Five tools are only proposals (probe-source, plan-guard, clip-render, clip-check, review-check). Each must be built and registered.', ...Array.from({ length: 9 }, (_, i) => `A limit of the work, number ${i + 2}.`)],
  requirements: { goal: 'Make the spoken words easier to follow and hand back the media with a report.', constraints: Array.from({ length: 11 }, (_, i) => `rule ${i + 1}`), inputs: ['clip', 'words', 'way', 'spans', 'decisions'], outputs: ['Edited media', 'Report of the cuts and checks'] },
  fields: FIELDS,
  steps: [
    step({ name: 'Probe the source and fix what it is', kind: 'tool', tool: 'wanted:probe-source', with: [{ input: 'video', from: 'field:Source clip' }, { input: 'sound', from: 'field:Source sound' }] }),
    step({ name: 'Hear and write down the whole source', kind: 'ai', where: 'client', orders: 'Listen to the whole source and write what is said with times.', thai: 'ฟังแล้วเขียนคำพูดพร้อมเวลา', outputs: [out('words_json', 'json'), out('listen_status', 'text'), out('heard_sha256', 'text')] }),
  ],
};

test(`replay ${FIRST.run}: both steps stay, the one without its tool is blocked with what was written, and every fault is named`, () => {
  const d = readAnswer(FIRST_ANSWER, BUILT_TOOLS);
  assert.equal(d.result, 'draft');
  if (d.result !== 'draft') return;
  // silent-drop: before, the first step vanished and a one-step workflow was saved
  assert.equal(d.steps.length, FIRST.agent_returned!.steps, 'every step the agent returned is kept');
  const blocked = d.steps[0] as { blocked?: { why: { code: string }[]; wrote: unknown }; tool?: string; with?: Record<string, string> };
  assert.deepEqual(blocked.blocked?.why.map((w) => w.code), ['missing-tool-definition']);
  assert.deepEqual(blocked.blocked?.wrote, FIRST_ANSWER.steps[0], 'what the agent wrote is kept to read');
  assert.equal(blocked.tool, 'wanted:probe-source');
  assert.deepEqual(blocked.with, { video: 'field:f1', sound: 'field:f2' }, 'its sources are kept, by the ids of the fields');
  assert.equal(d.fields.length, 6, 'no field is lost either');
  const named = codes(d.blockers);
  for (const fault of FIRST.faults.filter((f) => f !== 'silent-drop')) assert.ok(named.includes(fault), `${fault} is named: ${named.join(', ')}`);
  assert.ok(named.includes('no-cases'), 'a draft with no case says so');
  assert.equal(d.state, 'blocked', 'a draft with blockers is never ready');
  const claim = d.blockers.filter((b) => b.code === 'summary-claims-more-than-the-graph').map((b) => b.words).join(' ');
  for (const id of ['plan-guard', 'clip-render', 'clip-check', 'review-check']) assert.match(claim, new RegExp(id), `the summary names ${id}, which the graph neither has nor specifies`);
  assert.match(claim, /5/, 'and says five tools where the graph has none');
  assert.ok(d.blockers.every((b) => b.words && ['agent', 'person'].includes(b.for) && 'step' in b && 'field' in b), 'each blocker is { code, step, field, words, for }');
  assert.equal(d.blockers.find((b) => b.code === 'missing-tool-definition')?.step, 's1');
});

// ---------- the second: a repair of that draft asked for 11 steps and 5 tool specs; the fifth spec was cut without a word and its step refused, three inputs read what no tool gives ----------
const NEED = 'wanted:review-check';
const SPECS = [
  spec('probe-source', [port('video', 'video'), port('audio', 'sound')], [out('source_print', 'text'), out('length_s', 'number'), out('streams_json', 'json')]),
  spec('plan-guard', [port('plan_json', 'json'), port('kept_spans', 'text'), port('way', 'text'), port('length_s', 'number'), port('source_print', 'text'), port('heard_sha256', 'text'), port('listen_status', 'text')], [out('safe_plan', 'json')]),
  spec('clip-render', [port('video', 'video'), port('audio', 'sound'), port('safe_plan', 'json')], [out('new_video', 'video'), out('new_audio', 'sound')]),
  spec('clip-check', [port('video', 'video'), port('audio', 'sound'), port('new_video', 'video'), port('new_audio', 'sound'), port('safe_plan', 'json')], [out('tech_state', 'text'), out('tech_json', 'json'), out('new_print', 'text')]),
  spec('review-check', [port('safe_plan', 'json'), port('tech_state', 'text'), port('joins_state', 'text'), port('seen_print', 'text'), port('decisions', 'text')], [out('report', 'text')]),
];
const add = (s: Record<string, unknown>) => ({ op: 'add-step', target: '', after: '', step: step(s), field: FIELDS[0], case: { name: '', given: [], must: [], never: [], want: 'pass' }, requirements: FIRST_ANSWER.requirements });
const ai = (name: string, outputs: object[]) => add({ name, kind: 'ai', where: 'client', orders: `Do this part: ${name}.`, thai: 'ทำส่วนนี้', outputs });
const SECOND_ANSWER = {
  result: 'change', say: 'The whole workflow in eleven steps; the tools are proposals.', questions: [], cannot: [], wanted: SPECS,
  ops: [
    { ...add({}), op: 'remove-step', target: 's2' },
    add({ name: 'Probe the source (blocked until built)', kind: 'tool', tool: 'wanted:probe-source', with: [{ input: 'video', from: 'field:Source clip' }, { input: 'audio', from: 'field:Source sound' }] }),
    ai('Hear and write down the whole source', [out('words_json', 'json'), out('listen_status', 'text'), out('heard_sha256', 'text')]),
    ai('Check failed takes and noises', [out('faults_json', 'json')]),
    ai('Find kept spans and plan the cuts', [out('plan_json', 'json')]),
    add({ name: 'Check the cut plan (blocked until built)', kind: 'tool', tool: 'wanted:plan-guard', with: [{ input: 'plan_json', from: 'fact:plan_json' }, { input: 'kept_spans', from: 'field:Kept spans' }, { input: 'way', from: 'field:Way of work' }, { input: 'length_s', from: 'fact:length_s' }, { input: 'source_print', from: 'fact:source_print' }, { input: 'heard_sha256', from: 'fact:heard_sha256' }, { input: 'listen_status', from: 'fact:listen_status' }] }),
    add({ name: 'A person decides the plan', kind: 'gate', orders: 'Read the plan and decide the unsure cuts.' }),
    add({ name: 'Render at 1x (blocked until built)', kind: 'tool', tool: 'wanted:clip-render', with: [{ input: 'video', from: 'field:Source clip' }, { input: 'audio', from: 'field:Source sound' }, { input: 'safe_plan', from: 'fact:safe_plan' }] }),
    add({ name: 'Decode, length and sync (blocked until built)', kind: 'tool', tool: 'wanted:clip-check', with: [{ input: 'video', from: 'field:Source clip' }, { input: 'audio', from: 'field:Source sound' }, { input: 'new_video', from: 'file:s7.new_video' }, { input: 'new_audio', from: 'file:s7.new_audio' }, { input: 'safe_plan', from: 'fact:safe_plan' }] }),
    ai('Look closely at the joins', [out('joins_state', 'text'), out('seen_print', 'text')]),
    add({ name: 'A person plays it all', kind: 'gate', orders: 'Play the whole export.' }),
    add({ name: 'Check the sign-off and write the report (blocked until built)', kind: 'tool', tool: NEED, put: 'answer', with: [{ input: 'safe_plan', from: 'fact:safe_plan' }, { input: 'tech_state', from: 'fact:tech_state' }, { input: 'joins_state', from: 'fact:joins_state' }, { input: 'seen_print', from: 'fact:seen_print' }, { input: 'decisions', from: 'field:Earlier decisions' }] }),
    { ...add({}), op: 'add-case', case: { name: 'A kept pause, no media', given: ['', '', 'words', 'careful', '0-6', ''], must: ['kept'], never: [], want: 'pass' } },
    { ...add({}), op: 'add-case', case: { name: 'No review is no pass', given: ['', '', 'words', 'careful', '', ''], must: ['not reviewed'], never: [], want: 'pass' } },
  ],
};

test(`replay ${SECOND.run}: all ${SECOND.asked_steps} steps are laid, the cut of the fifth spec is a named refusal, its step is kept blocked, and each input is bound by the step that gives it or named`, () => {
  const before = readAnswer(FIRST_ANSWER, BUILT_TOOLS);
  assert.equal(before.result, 'draft');
  if (before.result !== 'draft') return;
  // the draft as it was saved then: the hearing step alone, as s2
  const on: ChangeOn = { draft: { steps: [{ ...before.steps[1], id: 's2' }], fields: before.fields, cases: [] }, words: 'make the whole workflow', said: [], step: null, failures: [], fromFailure: false, requirements: before.requirements };
  const c = readChange(SECOND_ANSWER, on, BUILT_TOOLS);
  assert.equal(c.result, 'change');
  assert.equal(c.draft.steps.length, SECOND.asked_steps, 'every step asked for is in the draft');
  assert.equal(c.rows.filter((r) => r.refused).length, 0, 'no step is refused away');
  const last = c.draft.steps.at(-1)!;
  assert.equal(last.tool, NEED);
  assert.deepEqual(last.blocked?.why.map((w: { code: string }) => w.code), ['missing-tool-definition']);
  assert.match(c.rows.find((r) => /sign-off/.test(r.words))!.words, /ติดอยู่/, 'its line says it is laid and blocked');
  assert.ok(c.blockers.some((b) => b.code === 'too-many' && /review-check/.test(b.words)), 'the spec past the fourth is named, not cut without a word');
  for (const fault of SECOND.faults) {
    const [code, field] = fault.split(':');
    if (code === 'unbound') {
      // contract 3 of the Architect: a typed output of a client step is a source for later steps, so these three are bound now, each by the step that gives it
      assert.ok(!c.blockers.some((b) => b.code === 'unbound' && b.field === field), `${field} is bound`);
      assert.ok(c.draft.steps.some((s: any) => s.where === 'client' && s.outputs?.some((o: any) => o.id === field)), `${field} is given by a client step`);
      continue;
    }
    const hit = c.blockers.filter((b) => b.code === code && (!field || b.step === last.id));
    assert.ok(hit.length, `${fault} is named: ${c.blockers.map((b) => `${b.code}:${b.field ?? b.step}`).join(', ')}`);
  }
  // an AI step the app does itself gives no typed outputs: a step that reads one is still named, with why
  const own = readChange({ ...SECOND_ANSWER, ops: SECOND_ANSWER.ops.map((o: any) => (o.step?.where === 'client' ? { ...o, step: { ...o.step, where: 'app' } } : o)) }, on, BUILT_TOOLS);
  const plan = own.blockers.find((b) => b.code === 'unbound' && b.field === 'plan_json')!;
  assert.match(plan.words, /plan_json/, 'it is named: an AI step the app does gives only its answer');
  assert.equal(plan.for, 'agent');
  assert.equal(c.blockers.filter((b) => b.code === 'tool-wanted').every((b) => b.for === 'person'), true, 'a tool wanted with its spec waits for a person to have it built');
  assert.equal(c.state, 'blocked');
  assert.ok(!c.blockers.some((b) => b.code === 'unbound' && ['length_s', 'source_print', 'safe_plan', 'new_video'].includes(String(b.field))), 'what a tool before gives is bound');
});

test('the one validator: a condition with no mark, a declared output without a source, and an input of the wrong kind are named; a graph that gives nothing is named', () => {
  const tools = [{ id: 'wanted:cut', name: 'cut', sort: 'wanted', in: [{ id: 'clip', name: 'clip', kind: 'video' }], outs: [{ id: 'done', name: 'done', kind: 'text' }] }];
  const fields = [{ id: 'f1', name: 'Words', kind: 'long' }];
  const b = graphBlockers({ steps: [{ id: 's1', name: 'cut it', who: 'code', kind: 'tool', tool: 'wanted:cut', with: { clip: 'field:f1' } }, { id: 's2', name: 'only then', who: 'person', kind: 'gate', onlyWhen: 'urgent' }], fields, outputs: [{ id: 'report', name: 'Report', from: 'fact:nothing' }] }, tools);
  assert.deepEqual(codes(b).sort(), ['condition-unknown', 'output-unsourced', 'tool-wanted', 'wrong-kind']);
  assert.deepEqual(codes(graphBlockers({ steps: [{ id: 's1', name: 'look', who: 'code', kind: 'tool', tool: 'wanted:cut', with: { clip: 'field:f1' } }], fields: [] }, [{ ...tools[0], outs: [] }])).includes('outputs-undeclared'), true);
});

test('the form is no gate in the answer: steps and no field are a draft, and a case gives what is sent', () => {
  const d = readAnswer({ ...FIRST_ANSWER, left: [], summary: 'Answers a question.', fields: [], requirements: { ...FIRST_ANSWER.requirements, outputs: ['answer'] }, steps: [step({ name: 'Answer', kind: 'ai', orders: 'Answer the question.', thai: 'ตอบคำถาม' })], cases: [{ name: 'usual', given: ['How many days?'], must: ['10'], never: [], want: 'pass' }] });
  assert.equal(d.result, 'draft');
  if (d.result !== 'draft') return;
  assert.deepEqual([d.fields.length, d.steps.length, d.cases.length, d.state], [0, 1, 1, 'ready'], JSON.stringify(d.blockers));
  assert.equal(d.cases[0].given, 'How many days?');
});

test('a list past its limit is a named refusal: steps past 12 are named, never cut without a word', () => {
  const steps = Array.from({ length: 14 }, (_, i) => step({ name: `Part ${i + 1}`, kind: 'ai', orders: 'Do it.', thai: 'ทำ' }));
  const d = readAnswer({ ...FIRST_ANSWER, steps, fields: [], left: [], summary: 'x' });
  if (d.result !== 'draft') return assert.fail(d.result);
  const cut = d.blockers.find((b) => b.code === 'too-many');
  assert.match(cut!.words, /14 รายการ.*12 รายการ.*Part 13 · Part 14/);
});

// ---------- a workflow with no form, from build to an approved version ----------
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, id = '';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin] = [await app.login('builder2'), await app.login('admin')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา ไม่มีฟอร์ม', about: 'ตอบเรื่องวันลาจากข้อความที่ส่งมา', from: 'draft' })).id;
});
after(async () => { await app.stop(); });

test('a workflow with no form is built, checked, tested, kept as a version and approved; no app and no MCP are needed', async () => {
  const mine = maker.in(id), { 'draft/form.json': _form, ...noForm } = LEAVE;
  await layFiles(maker, id, noForm);
  const page = ok(await mine.get('/api/draft'));
  assert.deepEqual(page.lacks, [], 'no lack for a form that is not there');
  const tested = ok(await mine.post('/api/draft/test'));
  assert.deepEqual([tested.right, tested.total, tested.passed], [3, 3, true], JSON.stringify(tested.results ?? tested).slice(0, 3000));
  const kept = ok(await mine.post('/api/draft/publish', {}));
  assert.equal(kept.version, 'v1');
  const version = JSON.parse(fs.readFileSync(path.join(app.context.config.projectsDir, id, 'workflows', 'main', 'v1.json'), 'utf8'));
  assert.deepEqual(version.form.fields.map((f: any) => [f.id, f.kind, f.must]), [['message', 'long', true]], 'the version has no form: its input is what is sent, as one text');
  const sent = ok(await mine.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก ไม่มีฟอร์ม' }));
  const waiting = ok(await admin.get('/api/admin/reviews')).waiting.find((r: any) => r.id === sent.id);
  ok(await admin.post(`/api/admin/reviews/${sent.id}/approve`, { against: waiting.live }));
  const live = ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'อนุมัติแล้ว', against: '' }));
  assert.equal(live.version, 'v1', 'the approved version is set to work');
});

test('a draft with a blocked step is blocked: it is said with its code, and it is not kept as a version', async () => {
  const mine = maker.in(id);
  const flow = (LEAVE['draft/flow.json'] as { steps: object[] }).steps;
  await layFiles(maker, id, { 'draft/flow.json': { steps: [...flow, { id: 's4', name: 'ตรวจด้วยเครื่องมือที่ยังไม่มี', who: 'code', kind: 'tool', tool: 'wanted:nothing', with: {}, blocked: { why: [{ code: 'missing-tool-definition', words: 'ไม่มีสเปกของเครื่องมือนี้' }], wrote: { kind: 'tool' } } }] } });
  const page = ok(await mine.get('/api/draft'));
  assert.ok(page.lacks.some((l: any) => l.code === 'missing-tool-definition' && l.step === 's4' && l.for === 'agent'), JSON.stringify(page.lacks));
  const no = await mine.post('/api/draft/publish', { why: 'ลอง' });
  assert.equal(no.status, 409);
});

test('the Engineer asks the Architect the set in use seats in the role, and the first line of the trace of its run is the identity of who answered', async () => {
  const { setInUse } = await import('../server/appAgents/sets.ts'), { holderOf } = await import('../server/appAgents/door.ts');
  const db = app.context.db, inUse = setInUse(db);
  assert.equal(holderOf(db, 'architect')?.agent, 'architect', 'today the role is filled by the agent of its own name');
  const r = ok(await maker.in(id).post('/api/architect/draft', { simulated: true, brief: 'พนักงานถามเรื่องวันลา ให้ AI ตอบสั้น ๆ หนึ่งย่อหน้าจากโน้ต ห้ามพูดคำว่า เบอร์โทร และคนส่งงานอ่านก่อนใช้' }));
  const first = db.prepare('SELECT name, output FROM agent_run_steps WHERE run_id = ? ORDER BY seq LIMIT 1').get(r.runId) as { name: string; output: string };
  assert.equal(first.name, 'identity');
  assert.deepEqual(JSON.parse(first.output).role, 'architect');
  assert.equal(JSON.parse(first.output).version, inUse.set.agents.architect?.version ?? 1);
  assert.equal(JSON.parse(first.output).evidence, 'simulated');
});
