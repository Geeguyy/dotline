// ONCE, points 1 and 2: the questions of the Architect stand beside its whole draft (decide), and in Build Workflow the person's own AI does the work, so no tool of this app is ever asked for. No AI is asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { noTrace } from '../server/appAgents/trace.ts';
import { architectAsk, BUILT_TOOLS, promptOf, readAnswer, SCHEMA } from '../server/architect/draft.ts';
import { layOps, type Draft } from '../server/architect/change.ts';
import { meansPlain, meansWords } from '../server/architect/means.ts';
import { DEFAULT_MAX_ROUNDS } from '../server/versions.ts';
import { runArchitect, type Run } from '../server/architect/runtime.ts';
import { saidAfter, saidRows } from '../server/studio/lacks.ts';
import { cardOf, isWhole, missingOf } from '../server/studio/missing.ts';
import { AGAIN, ASKS } from './fakes/onceAnswers.ts';

const agent = { id: 'architect', version: 2, model: '', effort: 'medium', limits: {}, parts: { system: 'S' } } as never, WORK = meansPlain({ runners: {} }, 'workflow'), APP = meansPlain({ runners: {} });
const run = (more: Partial<Run> = {}): Run => ({ mode: 'live', agent, name: 'Architect', set: 1, filled: {}, calls: 3, draft: null, brief: 'Tidy a contract', said: [], have: [], departments: [], notes: [], tools: BUILT_TOOLS, means: WORK, repairs: 2, ...more });
const ran = async (answers: unknown[], more: Partial<Run> = {}) => { const sent: any[] = [], left = [...answers]; const r = await runArchitect(run(more), { trace: noTrace(), ask: async (_a, q) => { sent.push(q); return { answer: structuredClone(left.length > 1 ? left.shift() : left[0]), mode: 'claude-local', model: 'm', ms: 1, tokensIn: 1, tokensOut: 1 } as never; } }); return { r: r as any, sent }; };

test('decide: every question comes beside the whole draft, in the shape of the contract; what cannot be a choice is no choice, and an advice that is none of them is none', () => {
  assert.ok((SCHEMA.required as string[]).includes('decide'));
  const d = readAnswer(ASKS) as any; assert.equal(d.result, 'draft'); assert.equal(d.steps.length > 1, true);
  assert.deepEqual(d.decide.map((x: any) => [x.step, x.choices.length, x.advice]), [['Read the contract', 2, 'flag'], ['', 0, ''], ['Write the summary', 2, '']]);
  const odd = readAnswer({ ...ASKS, decide: [{ step: 'x', what: 'Which?', why: 'W', choices: [{ value: 'a', label: 'A', effect: '' }], advice: 'a' }, { what: '' }, { what: 'Which?' }, { what: 'Many?', why: 'W', choices: ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value, label: value, effect: '' })), advice: 'z' }] }) as any;
  assert.deepEqual(odd.decide.map((x: any) => [x.what, x.choices.length, x.advice]), [['Which?', 0, ''], ['Many?', 4, '']]); assert.ok(odd.blockers.some((b: any) => b.code === 'too-many' && /e/.test(b.words)), 'a choice that is not read is said');
});
test('an answer without decide is read as before, to the byte beside the empty list', () => {
  const { decide: _, ...old } = ASKS, { decide, ...now } = readAnswer(old) as any, { decide: __, ...same } = readAnswer({ ...ASKS, decide: [] }) as any; assert.deepEqual(decide, []); assert.deepEqual(now, same);
});
test('the questions are rows of the one list: decide, stopping the design, with why, choices and advice; the first draft begins them anew and a change keeps them', () => {
  const decide = (readAnswer(ASKS) as any).decide, draft = { steps: [{ id: 's1', name: 'Read the contract' }, { id: 's2', name: 'Write the summary' }] }, rows = saidRows({ decide }, draft.steps).map((r) => missingOf(r, true));
  assert.deepEqual(rows.map((r) => [r.kind, r.sort, r.stops, r.step, r.advice]), [['decide', 'decide', 'design', 's1', 'flag'], ['decide', 'decide', 'design', null, null], ['decide', 'decide', 'design', 's2', null]]);
  assert.ok(rows.every((r) => r.why && r.text)); assert.equal(rows[0].choices[0].effect, ASKS.decide[0].choices[0].effect); assert.equal(cardOf(rows).length, 3); assert.equal(isWhole(rows), false);
  assert.deepEqual(saidAfter({ decide }, { first: false }).decide, decide); assert.deepEqual(saidAfter({ decide }, { first: true, decide: [] }).decide, []);
});
test('a repair that gives no question again does not lose one', async () => {
  const bad = { ...ASKS, steps: [...ASKS.steps, { ...ASKS.steps[1], name: 'Check it', kind: 'check', rules: [{ rule: 'length', words: [], max: 900, text: '' }], from: 'fact:nothing' }] }, { r, sent } = await ran([bad, { ...ASKS, decide: [] }]);
  assert.equal(sent.length, 2); assert.equal(r.drafted.decide.length, 3);
});
test('the means say who does the work: in Build Workflow the own AI of the person with its own tools, and no tool is wanted; Build App is told what it was told', () => {
  const work = meansWords(WORK), app = meansWords(APP), q = architectAsk(agent, 'x', [], [], [], BUILT_TOOLS, WORK).prompt, was = architectAsk(agent, 'x', [], [], [], BUILT_TOOLS, APP).prompt;
  assert.match(work, /own AI/); assert.match(work, /where "client"/); assert.match(work, /ability/); assert.doesNotMatch(work, /Tools that are missing (may|cannot) be built/); assert.match(work, /not a reason/i);
  assert.match(app, /Tools that are missing cannot be built on this machine now/); assert.doesNotMatch(q, /write its spec in "wanted"/); assert.match(was, /write its spec in "wanted"/);
  assert.equal(promptOf('x', [], [], [], BUILT_TOOLS, null).includes('write its spec in "wanted"'), true);
});
test('a draft that still asks for tools (Architect 2) demands none in Build Workflow: the step is of the client, names the ability and what comes back, and nothing blocks', async () => {
  const { r } = await ran([AGAIN]), d = r.drafted, cut = d.steps.find((s: any) => s.name === 'Cut the recording');
  assert.deepEqual([d.wanted, d.blockers.filter((b: any) => /tool/.test(b.code)), d.lacks], [[], [], []], JSON.stringify(d.blockers));
  assert.deepEqual([cut.kind, cut.where, cut.ability, cut.outputs.map((o: any) => [o.id, o.kind])], ['ai', 'client', 'Cut a recording', [['cut', 'sound'], ['seconds', 'number']]]); assert.match(cut.does, /Applies the cut list to a copy/); assert.match(cut.does, /cannot/);
  assert.equal(d.outputs[0].from, 'fact:cut', 'what read the file of the tool reads what the client hands in'); assert.equal(d.steps.some((s: any) => String(s.tool ?? '').startsWith('wanted:')), false);
  const app = await ran([AGAIN], { means: APP, repairs: 0 }); assert.equal(app.r.drafted.wanted.length, 1); assert.ok(app.r.drafted.blockers.some((b: any) => b.code === 'tool-wanted'));
});
test('the same of a change of a draft: a step that waits for a tool becomes one of the client when the Architect changes it, and none is asked for', async () => {
  const draft = (readAnswer(AGAIN) as any), before: Draft = { steps: draft.steps, fields: draft.fields, cases: [], outputs: draft.outputs }, s = AGAIN.steps[1];
  const answer = { result: 'change', say: 'x', questions: [], cannot: [], wanted: [], ops: [{ op: 'change-step', target: 's2', after: '', step: s, field: {}, case: {}, requirements: {}, outputs: [] }] }, change = { words: 'mend', said: [], step: null, failures: [], fromFailure: false, requirements: null };
  const { r, sent } = await ran([answer], { draft: before, change }), now = r.changed.draft.steps[1]; assert.deepEqual([now.kind, now.where, now.ability], ['ai', 'client', 'Cut a recording']); assert.doesNotMatch(sent[0].prompt, /write its spec in "wanted"/);
  assert.equal(layOps(before, answer.ops).draft.steps[1].tool, 'wanted:cut-sound', 'outside of it nothing is turned');
});
test('a tool the app has not is an ability and an input that is not given is of the run: neither is a fault of the workflow', () => {
  const rows = [{ kind: 'live', code: 'tool-wanted', group: 'connect' as const, blocks: false }, { kind: 'file', group: 'connect' as const, blocks: false }].map((r) => missingOf(r, true));
  assert.deepEqual(rows.map((r) => r.sort), ['ability', 'input']); assert.equal(isWhole(rows), true);
});
test('the agent is told which language the person writes, by their own words and not by the skill', () => {
  const ask = (brief: string, said: any[] = []) => promptOf(brief, said, [], [], BUILT_TOOLS, WORK), skill = '=== SKILL.md (9 characters, whole) ===\nCut calls.';
  assert.match(ask(`สร้าง workflow จาก Skill นี้\n\nThe skill given with this brief, 1 file, each whole:\n\n${skill}`), /The person writes Thai/); assert.doesNotMatch(ask(skill), /The person writes/);
  assert.match(ask('Make a workflow'), /The person writes in the language of these words of theirs: "Make a workflow"/); assert.match(ask('Make a workflow', [{ q: 'Who?', a: 'ฉันเอง' }]), /The person writes Thai/);
});

// Real test, 30 Dec 2026: the Architect wrote "steps run in one direction" and asked, or called impossible, what jobDecide.ts does already (decision "return")
test('<means> says what a "no" at a gate does: the job goes round again with the words of the person, up to the limit of rounds', () => {
  for (const means of [WORK, APP]) {
    const line = meansWords(means).split('\n').find((l) => l.startsWith('When the person at a gate')); assert.ok(line, 'the line stands');
    assert.match(line, new RegExp(`at most ${DEFAULT_MAX_ROUNDS} rounds`)); assert.match(line, /first step/); assert.match(line, /no step, no field, no question/);
  }
});
