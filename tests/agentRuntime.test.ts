// The Architect's one runtime (job 1b, 28 Dec 2026): the maker's door and the owner's Playground ask the same question, to the byte, for the same words and the same version; the mode is always named.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { runArchitect } from '../server/architect/runtime.ts';
import { withCode } from '../server/appAgents/shelf.ts';
import { quietTries } from '../server/appAgents/playground.ts';
import type { AskRequest } from '../server/ai/types.ts';
import { fakeAi, layFiles, startTestApp, type Client } from './helpers.ts';

const HEADLINE = 'Headline checker: trim the input; 1–60 characters PASS, empty or >60 FAIL; return count and reason.';
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, mine: Client, owner: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const PLAY = '/api/owner/agents-playground';
const T = { trim: true, least: 1, most: 60, notEnd: [], how: '<=', table: '', key: '' };
const FORM = { result: 'draft', questions: [], cannot: [], left: [], name: 'Headline checker', summary: 'นับตัวอักษร', notes: [], wanted: [], requirements: { goal: HEADLINE, constraints: ['1–60 PASS'], inputs: ['Headline'], outputs: ['Result'] },
  fields: [{ name: 'Headline', kind: 'text', must: false, help: '', options: [] }],
  steps: [{ name: 'ตรวจตามกฎ', kind: 'tool', orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: 'text-rule', from: 'field:Headline', with: [{ input: 'text', from: 'field:Headline' }], settings: T, put: 'answer' }],
  cases: [{ name: 'ว่าง', given: [''], must: ['Result: FAIL'], never: [], want: 'pass' }, { name: '60', given: ['x'.repeat(60)], must: ['Result: PASS'], never: [], want: 'pass' }] };
const CHANGE = { result: 'change', say: 'ok', questions: [], cannot: [], ops: [], wanted: [] };
/** a real AI that answers by a rule of the test, on an account that counts as open */
async function withAi<T>(work: (sent: AskRequest[]) => Promise<T>): Promise<T> {
  const ai = fakeAi(app, (r) => (r.purpose === 'architect-change' ? CHANGE : FORM)), was = app.context.llm;
  app.context.llm = { ...app.context.llm, status: async () => ({ ok: true as const }) };
  try { return await work(ai.sent); } finally { app.context.llm = was; ai.restore(); }
}
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); maker = await app.login('builder2'); owner = await app.login('owner'); mine = maker.in(ok(await maker.post('/api/projects', { name: 'หัวข้อข่าว', about: 'x', from: 'draft', kind: 'app' })).id); });
after(async () => { await app.stop(); });

test('one runtime: the same words and the same version are the same question at both doors, byte for byte; a draft and its change', async () => {
  await withAi(async (sent) => {
    const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE }));
    const studio = sent.at(-1)!, departments = /^Departments of the company: (.+)$/m.exec(studio.prompt)?.[1].split(', ') ?? [];
    const { id } = ok(await owner.post(PLAY, { agent: 'architect', message: HEADLINE, given: { notes: '', departments: departments.join('\n') }, way: 'account' })); await quietTries();
    const play = sent.at(-1)!;
    assert.deepEqual([play.purpose, play.agent, play.system, play.prompt], [studio.purpose, studio.agent, studio.system, studio.prompt], 'the first draft: one question');
    // the change of that draft: the maker sends the draft as the page holds it, the Playground goes on from the draft it showed
    await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases }, 'draft/talk.json': { requirements: d.requirements, thread: [] } });
    ok(await mine.post('/api/architect/change', { words: 'change the limit to 80' }));
    const studioChange = sent.at(-1)!;
    ok(await owner.post(`${PLAY}/${id}/say`, { message: 'change the limit to 80' })); await quietTries();
    const playChange = sent.at(-1)!;
    assert.equal(studioChange.purpose, 'architect-change');
    assert.deepEqual([playChange.purpose, playChange.agent, playChange.system, playChange.prompt], [studioChange.purpose, studioChange.agent, studioChange.system, studioChange.prompt], 'the change: one question');
  });
});

test('the mode is named by the caller: without one the runtime refuses and asks nothing', async () => {
  let asked = 0;
  const base = { agent: withCode('architect'), name: 'Architect', set: 1, filled: {}, calls: 1, draft: null, brief: HEADLINE, said: [], have: [], departments: [], notes: [] };
  await assert.rejects(runArchitect({ ...base, mode: undefined as never }, { ask: async () => { asked += 1; throw new Error('no'); } }), /AI จริง|Simulated/);
  await assert.rejects(runArchitect({ ...base, mode: 'live', calls: 0 }, { ask: async () => { asked += 1; throw new Error('no'); } }), /กี่ครั้ง/);
  assert.equal(asked, 0);
  const got = await runArchitect({ ...base, mode: 'simulated' }, { ask: async (_, r) => { assert.equal(r.route?.way, 'stand-in'); return { answer: FORM, tokensIn: 0, tokensOut: 0, ms: 1, mode: 'stand-in', brand: 'claude', model: '', note: '', command: '', sent: { system: r.system, prompt: r.prompt } } as never; } });
  assert.equal(got.kind, 'draft');
});

test('the trace: a maker\'s run is written while it goes, with what was sent and what came back; the owner reads it without a word of the company, a word that must not be found is nowhere', async () => {
  const SECRET = 'Zanzibarquill';
  const d = ok(await mine.post('/api/architect/draft', { brief: `${HEADLINE} ${SECRET}`, simulated: true }));
  assert.match(d.runId, /^R-/);
  const run = ok(await mine.get(`/api/architect/runs/${d.runId}`));
  assert.deepEqual([run.where, run.evidence, run.state, run.agent, run.version, run.tests], ['studio', 'simulated', 'done', 'architect', 1, null]);
  const ask = run.steps.find((s: any) => s.kind === 'agent');
  assert.ok(ask.input.includes(SECRET) && ask.output.includes('text-rule'), 'the maker reads what was sent and what came back'); assert.equal(ask.evidence, 'simulated');
  // lab-link Gate A: the identity of who answers is the first line of every run (CONTRACT.md 9)
  assert.deepEqual(run.steps.map((s: any) => [s.kind, s.name === 'identity' ? 'identity' : s.state]), [['check', 'identity'], ['check', 'skipped'], ['agent', 'done'], ['check', 'done'], ...run.steps.slice(4).map(() => ['check', 'skipped'])], 'six empty slots: the Architect worked alone, and the trace says so; a stand-in is not sent back to mend');
  await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases } });
  const c = ok(await mine.post('/api/architect/change', { words: `${SECRET}: translate the headline to French`, simulated: true }));
  assert.equal(c.result, 'cannot'); assert.match(c.runId, /^R-/);
  const listed = ok(await owner.get('/api/owner/agents-runs?agent=architect&days=30')), mine1 = listed.runs.find((r: any) => r.id === d.runId);
  assert.ok(mine1 && mine1.company && !('steps' in mine1), 'listed with its company, without steps'); assert.equal(typeof listed.more, 'boolean');
  for (const id of [d.runId, c.runId]) {
    const seen = ok(await owner.get(`/api/owner/agents-runs/${id}`));
    assert.ok(seen.steps.length && seen.steps.every((s: any) => s.input === null && s.output === null && s.error === null && s.hidden === 'company'));
    assert.ok(!JSON.stringify(seen).includes(SECRET), 'a company\'s words never reach the owner');
  }
  assert.ok(!JSON.stringify(listed).includes(SECRET));
  assert.equal((await maker.in('customer-reply').get(`/api/architect/runs/${d.runId}`)).status !== 200, true, 'another project does not read it');
  assert.equal((await maker.get(`/api/owner/agents-runs/${d.runId}`)).status, 403);
});

test('the trace of a Playground turn: the turn names its run, and the owner reads the words of their own try', async () => {
  const { id } = ok(await owner.post(PLAY, { agent: 'architect', message: HEADLINE, way: 'stand-in' })); await quietTries();
  const turn = ok(await owner.get(`${PLAY}?agent=architect&try=${id}`)).shown.versions[0].turns[0], run = ok(await owner.get(`/api/owner/agents-runs/${turn.runId}`));
  assert.deepEqual([run.where, run.company, run.evidence, run.state], ['playground', null, 'simulated', 'done']);
  assert.ok(run.steps.find((s: any) => s.kind === 'agent').input.includes('Headline checker'), 'the owner\'s own words');
});

test('Apply, back and Discard are done by the server: Apply names the run, the ticked rows and the print; an old print writes nothing; back brings the draft before once; after a reload the draft and the talk are as they were left', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true })), files = async () => ok(await mine.get(`/api/project-files/${mine.project}`)).files, value = async (p: string) => (await files())[p]?.value;
  await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases }, 'draft/talk.json': { thread: [{ who: 'me', text: HEADLINE }, { who: 'agent', kind: 'built' }] } });
  const c = ok(await mine.post('/api/architect/change', { words: 'also fail when the headline ends with a full stop', simulated: true }));
  let talk = await value('draft/talk.json'); const item = talk.thread.at(-1);
  assert.deepEqual([talk.thread.at(-2).text, item.kind, item.state, item.runId, item.print], ['also fail when the headline ends with a full stop', 'change', 'open', c.runId, c.print], 'the talk is written by the server');
  assert.equal((await value('draft/flow.json')).steps[0].set.notEnd, undefined, 'nothing of the draft before Apply');
  const old = await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: 'x'.repeat(16) }); assert.equal(old.status, 409); assert.match(old.data.error, /ร่างเปลี่ยนไป/);
  // changed by hand meanwhile: the print the run was asked on is old now, and nothing is written
  const steps = structuredClone(d.steps); steps[0].name = 'นับ (แก้เอง)'; await layFiles(maker, mine.project, { 'draft/flow.json': { steps } });
  const moved = await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: c.print }); assert.equal(moved.status, 409); assert.equal((await value('draft/flow.json')).steps[0].name, 'นับ (แก้เอง)');
  await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps } });
  const a = ok(await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: c.print }));
  assert.deepEqual((await value('draft/flow.json')).steps[0].set.notEnd, ['.'], 'Apply wrote the draft'); assert.notEqual(a.print, c.print);
  talk = await value('draft/talk.json'); assert.equal(talk.thread.at(-1).state, 'applied', 'after a reload the bubble says applied, not Apply');
  assert.equal((await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: a.print })).status, 409, 'once');
  ok(await mine.post('/api/architect/undo', { run: c.runId }));
  assert.equal((await value('draft/flow.json')).steps[0].set.notEnd, undefined, 'back'); assert.equal((await value('draft/talk.json')).thread.at(-1).state, 'undone');
  assert.equal((await mine.post('/api/architect/undo', { run: c.runId })).status, 409, 'back only once');
  const e = ok(await mine.post('/api/architect/change', { words: 'at most 50 characters', simulated: true }));
  assert.match(JSON.stringify(e.rows), /most: 60 → 50/); ok(await mine.post('/api/architect/discard', { run: e.runId }));
  assert.equal((await value('draft/talk.json')).thread.at(-1).state, 'discarded'); assert.equal((await value('draft/flow.json')).steps[0].set.most, 60);
  const run = ok(await mine.get(`/api/architect/runs/${c.runId}`)), names = run.steps.filter((s: any) => s.kind === 'decision').map((s: any) => [s.name, Boolean(s.by)]);
  assert.deepEqual(names, [['Apply', true], ['Undo', true]], 'the presses stand in the trace with the person'); assert.deepEqual(ok(await mine.get(`/api/architect/runs/${e.runId}`)).steps.filter((s: any) => s.kind === 'decision').map((s: any) => s.name), ['Discard']);
});

test('after a change the cases are run by a press: by code alone, the result stands in the talk and in the trace; a repair from a failure goes the way of a change and never touches what a case expects', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true })), value = async (p: string) => ok(await mine.get(`/api/project-files/${mine.project}`)).files[p]?.value;
  await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases }, 'draft/talk.json': { thread: [{ who: 'agent', kind: 'built' }] } });
  const was = app.context.llm.ask; let asked = 0; app.context.llm.ask = async (r) => { asked += 1; return was(r); };
  const c = ok(await mine.post('/api/architect/change', { words: 'at most 50 characters', simulated: true })); asked = 0;
  ok(await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: c.print }));
  const t = ok(await mine.post('/api/architect/test', { run: c.runId })); app.context.llm.ask = was;
  assert.equal(asked, 0, 'steps of code alone: no AI'); assert.equal(t.evidence, 'code');
  assert.deepEqual([t.passed, t.of], [4, 6], JSON.stringify(t.cases)); assert.ok(t.failed.some((f: any) => /60/.test(f.name)), 'the case of 60 fails now');
  const item = (await value('draft/talk.json')).thread.at(-1); assert.deepEqual([item.kind, item.passed, item.of, item.runId], ['tested', 4, 6, c.runId]);
  const run = ok(await mine.get(`/api/architect/runs/${c.runId}`)); assert.deepEqual([run.tests.passed, run.tests.of, run.tests.cases.length], [4, 6, 6]);
  assert.deepEqual(run.steps.filter((s: any) => ['decision', 'check'].includes(s.kind) && s.parent !== null || s.kind === 'decision').map((s: any) => s.name), ['Apply', 'Retest', 'cases']);
  // each node of each case stands under it: its tool, what went in, what came out, by code; and the makers find the run in the list of their project
  const nodes = run.steps.filter((s: any) => s.kind === 'tool' && s.parent === run.steps.find((x: any) => x.name === 'cases').seq), sixty = nodes.find((s: any) => /61 characters|61 ตัว/.test(s.output) || /Characters: 61/.test(s.output));
  assert.equal(nodes.length, 6); assert.match(sixty.name, /^C-\d+ · .+ · text-rule$/); assert.match(sixty.output, /Result: FAIL/); assert.ok(sixty.input.length > 60); assert.equal(sixty.evidence, 'code');
  const list = ok(await mine.get('/api/architect/runs')).runs; assert.ok(list.some((x: any) => x.id === c.runId && x.tests.of === 6)); assert.ok(list.every((x: any) => x.where === 'studio')); assert.notEqual((await maker.in('customer-reply').get('/api/architect/runs')).status, 200, 'a project that is not theirs shows none');
  const seen = ok(await owner.get(`/api/owner/agents-runs/${c.runId}`)); assert.ok(!JSON.stringify(seen.steps).includes('Characters:'), 'the owner reads no word of a node'); assert.deepEqual([seen.tests.passed, seen.tests.of, seen.tests.cases], [4, 6, null], 'the owner reads the count, not the cases of a company');
  // a repair: from the failures the server kept; an operation on what a case expects is refused, the rest is laid
  const target = (await value('draft/cases.json')).cases.find((x: any) => /^60/.test(x.name));
  const ai = fakeAi(app, () => ({ result: 'change', say: 'คืนค่า 60', questions: [], cannot: [], wanted: [], ops: [{ op: 'change-step', target: 's1', after: '', step: { ...FORM.steps[0], settings: { ...T, most: 60 } }, field: FORM.fields[0], case: FORM.cases[0], requirements: FORM.requirements }, { op: 'change-case', target: target.id, after: '', step: FORM.steps[0], field: FORM.fields[0], case: { name: target.name, given: [target.input.f1], must: ['Result: FAIL'], never: [], want: 'pass' }, requirements: FORM.requirements }] }));
  const live = app.context.llm; app.context.llm = { ...live, status: async () => ({ ok: true as const }) };
  let r: any; try { r = ok(await mine.post('/api/architect/change', { words: 'fix the failing cases', repair: c.runId })); } finally { app.context.llm = live; ai.restore(); }
  assert.match(ai.sent[0].prompt, /<failed>[\s\S]*60/, 'the failures went with the question'); assert.equal(r.fromFailure, true);
  assert.deepEqual(r.rows.map((x: any) => [x.op, Boolean(x.refused)]), [['change-step', false], ['change-case', true]], 'what a case expects is not touched on the way of a repair');
});

test('the question says plainly that the listed tools are steps for the workflow, not tools of the Architect; version 1 and its contract stay as they are', async () => {
  const { architectAsk, TOOLS_ARE_STEPS } = await import('../server/architect/draft.ts'), { changeAsk } = await import('../server/architect/change.ts'), agent = withCode('architect');
  const q = architectAsk(agent, HEADLINE, [], [], []), c = changeAsk(agent, { draft: { steps: [], fields: [], cases: [] }, words: 'x', said: [], step: null, failures: [], fromFailure: false, requirements: null });
  for (const one of [q, c]) { assert.ok(one.prompt.includes(TOOLS_ARE_STEPS)); assert.ok(one.prompt.indexOf('<tools>') < one.prompt.indexOf(TOOLS_ARE_STEPS), 'said right after the list'); }
  assert.match(TOOLS_ARE_STEPS, /not tools of your own/); assert.match(agent.parts.system, /You have no tools\./, 'the orders of version 1 are not changed');
});
