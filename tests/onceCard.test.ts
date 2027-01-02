// ONCE, points 3, 4 and 6: one card with every question, one press that answers it, the reason when the agent stops, and the language of the person. The start is what the owner's project went through: eight messages, tools that were demanded, a file
// counted as a fault. The AI is the pretend program of tests/fakes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { cardOf, isWhole } from '../server/studio/missing.ts';
import { personWrote } from '../server/studio/say.ts';
import { standOf } from '../studio/workflow/stand.js';
import { backOf } from '../studio/live/back.js';
import { toGraph } from '../studio/live/map.js';
import { AGAIN, ASKS } from './fakes/onceAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), AI = '/api/owner/ai-connection';
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const home = (f: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', f), asked = () => (fs.existsSync(home('asked.jsonl')) ? fs.readFileSync(home('asked.jsonl'), 'utf8').trim().split('\n').length : 0);
const says = (first: object, fill: unknown[] = [], change: object = {}) => { fs.writeFileSync(home('answer.json'), JSON.stringify(first)); fs.writeFileSync(home('answer-change.json'), JSON.stringify(change)); fs.writeFileSync(home('answer-fill.json'), JSON.stringify(fill)); };
const see = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id);
const EMPTY = { goal: { text: '', from: '' }, purposes: [], evidence: [], capabilities: [], rules: [], steps: [], fields: [], outputs: [], cases: [], notes: [], skills: [], unknown: [] };
const make = async (words: string, first: object, fill: unknown[] = [EMPTY]) => { says(first, fill); const id = ok(await me.post('/api/projects', { name: 'Once', about: '', from: 'draft' })).id as string; ok(await me.in(id).post('/api/architect/propose', { words, create: true })); return id; };
const answer = (id: string, base: string, answers: object[]) => me.post(`/api/studio/projects/${id}/answers`, { base, answers }), bytes = (id: string) => { const dir = app.context.projects().find((p) => p.id === id)!.dir; return (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => f + fs.readFileSync(path.join(dir, f), 'utf8')).join(); };
const VALUE = (r: any): string => (r.kind === 'noApprover' ? 'me' : r.choices[0]?.value ?? 'The words of the person for this one.');
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 300, pretendAi: true });
  makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' }); me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); ok(await me.post('/api/session/role', { role: 'owner' }));
  ok(await me.post(`${AI}/connect`, { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); } ok(await me.post('/api/session/role', { role: 'engineer' }));
});
after(() => app.stop());

test('a request for work this app has no tool for: made and saved at once, one card, no tool demanded, no file a fault', async () => {
  const id = await make('Shorten a recording with these notes', { ...AGAIN, fields: [{ ...AGAIN.fields[0], name: 'Recording', kind: 'file', accept: 'sound' }, ...AGAIN.fields], cases: [{ ...AGAIN.cases[0], given: ['', 'Launch day'] }] }), p = await see(id), card = cardOf(p.lacks) as any[];
  assert.equal(p.draft.steps.length > 0, true); assert.equal(p.lacks.some((r: any) => /tool/i.test(`${r.kind} ${r.code ?? ''}`)), false); assert.equal(p.canvas.steps.s2.capability, 'Cut a recording'); assert.ok(p.canvas.steps.s2.evidence?.length, 'what the Architect typed that comes back is the evidence'); assert.equal(p.lacks.some((r: any) => r.kind === 'noEvidence' && r.step === 's2'), false);
  for (const r of p.lacks.filter((x: any) => x.kind === 'file')) assert.deepEqual([r.sort, r.stops], ['input', 'run']);
  assert.ok(card.every((r) => r.why && (r.choices.length === 0 || (r.choices.length >= 2 && r.choices.length <= 4))), JSON.stringify(card)); assert.deepEqual(card.find((r) => r.kind === 'noApprover').choices.map((c: any) => c.value).slice(0, 1), ['me']);
  assert.equal(card.find((r) => r.kind === 'noApprover').advice, 'me', 'nobody else is in the project');
});
test('the advice of every question, taken in one press: no AI is asked, the card is gone, what was decided is kept, and one Undo gives it all back', async () => {
  const id = await make('Summarise a contract', ASKS), p = await see(id), card = cardOf(p.lacks) as any[], mine = card.filter((r) => r.kind === 'decide'); assert.equal(mine.length, 3); assert.equal(isWhole(p.lacks), false);
  const only = { ...ASKS, decide: ASKS.decide.slice(0, 1) }, two = await make('Summarise a contract', only, [{ ...EMPTY, unknown: [{ row: 'noPurpose:f1', question: 'What is the contract for?' }] }]), q = await see(two), rows = cardOf(q.lacks) as any[], n = asked(), was = q.print;
  const r = ok(await answer(two, q.print, rows.map((x) => ({ id: x.id, value: x.advice ?? VALUE(x) })))); assert.equal(asked(), n, 'no AI'); assert.equal(r.state, 'done', JSON.stringify(r).slice(0, 600)); assert.equal(cardOf(r.lacks).filter((x: any) => x.kind === 'decide').length, 0); assert.ok(r.run);
  const now = await see(two); assert.match(JSON.stringify(JSON.parse(fs.readFileSync(path.join(app.context.projects().find((x) => x.id === two)!.dir, 'draft/talk.json'), 'utf8')).requirements.constraints), /no date\?: Name it in the summary/); assert.deepEqual(now.draft.steps, q.draft.steps); assert.equal(now.draft.fields[0].help, 'The words of the person for this one.'); assert.equal(now.lacks.some((x: any) => x.id === 'noPurpose:f1'), false);
  ok(await me.in(two).post('/api/studio/turn', { what: 'undo' })); const back = await see(two); assert.equal(back.print, was); assert.equal(cardOf(back.lacks).filter((x: any) => x.kind === 'decide').length, 1);
});
test('what code cannot lay is asked of the agent once for all of it; what it changes at the named steps is applied, and anything beyond waits for Apply', async () => {
  const step = { ...ASKS.steps[1], orders: 'Write every duty in full.' }, op = (o: object) => ({ op: 'change-step', target: 's2', after: '', step, field: {}, case: {}, requirements: {}, outputs: [], ...o }), change = (ops: object[]) => ({ result: 'change', say: 'Every duty stands in full.', questions: [], cannot: [], wanted: [], ops });
  for (const [ops, state] of [[[op({})], 'done'], [[op({}), op({ target: 's1', step: { ...ASKS.steps[0], orders: 'Something else.' } })], 'waits']] as const) {
    const id = await make('Summarise a contract', ASKS), p = await see(id), card = cardOf(p.lacks) as any[]; says(ASKS, [EMPTY], change([...ops])); const n = asked();
    const r = ok(await answer(id, p.print, card.map((x) => ({ id: x.id, value: /100 words/.test(x.text) ? 'full' : x.advice ?? VALUE(x) })))); assert.equal(asked(), n + 1, 'once'); assert.equal(r.state, state, JSON.stringify(r).slice(0, 500));
    const now = await see(id); assert.equal(now.draft.steps[1].does, state === 'done' ? 'Write every duty in full.' : ASKS.steps[1].orders); assert.equal(cardOf(now.lacks).filter((x: any) => x.kind === 'decide').length, state === 'done' ? 0 : 3);
    if (state === 'waits') { const item = now.thread.findLast((x: any) => x.type === 'proposal'); ok(await me.in(id).post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base })); assert.equal(cardOf((await see(id)).lacks).filter((x: any) => x.kind === 'decide').length, 0); }
  }
});
test('the agent gives no change for the card: refused, the workflow and its questions stand as they were, and what the person answered stays in the talk', async () => {
  const id = await make('Summarise a contract', ASKS), p = await see(id), card = cardOf(p.lacks) as any[]; says(ASKS, [EMPTY], { result: 'cannot', say: 'This cannot be done here.', questions: [], cannot: [{ what: 'Every duty', why: 'No step reads them.', instead: '' }], wanted: [], ops: [] });
  const r = ok(await answer(id, p.print, card.map((x) => ({ id: x.id, value: x.advice ?? VALUE(x) })))), now = await see(id); assert.equal(r.state, 'refused'); assert.equal(now.print, p.print); assert.equal(cardOf(now.lacks).length, card.length); assert.match(JSON.stringify(now.thread), /My answers to the questions[\s\S]*This cannot be done here/);
});
test('nothing is written when any answer is refused: an old base, a row that is not on the card, a choice that is none, an empty or a missing answer, or a word the call does not know', async () => {
  const id = await make('Summarise a contract', ASKS), p = await see(id), card = cardOf(p.lacks) as any[], all = card.map((x) => ({ id: x.id, value: x.advice ?? VALUE(x) })), was = bytes(id), n = asked();
  const no = async (base: string, answers: object[], code: string) => { const r = await answer(id, base, answers); assert.equal(r.data.code, code, JSON.stringify(r.data)); assert.ok(r.status >= 400); assert.equal(bytes(id), was); };
  await no('old', all, 'answers_stale'); await no(p.print, [...all, { id: 'goal:none', value: 'x' }], 'answer_unknown'); await no(p.print, [all[0], ...all], 'answer_unknown'); await no(p.print, all.slice(1), 'answer_missing'); await no(p.print, [], 'answer_missing');
  await no(p.print, all.map((x) => ({ ...x, value: '  ' })), 'answer_empty'); await no(p.print, card.map((x) => ({ id: x.id, value: x.kind === 'noApprover' ? 'u99999' : VALUE(x) })).concat([{ id: 'x', value: 'y' }]), 'answer_unknown'); assert.equal(asked(), n);
  assert.equal((await app.anonymous().post(`/api/studio/projects/${id}/answers`, { base: p.print, answers: all })).status, 401);
});
test('a note the agent drafted is approved on the card only with its whole words before the person, and not when they changed since', async () => {
  const words = 'Summarise a contract. Keep these as a project note: Never promise a date.', fill = { ...EMPTY, notes: [{ name: 'Contract', steps: ['s1'], lines: ['Never promise a date'] }] }, id = await make(words, { ...ASKS, decide: [] }, [fill]), p = await see(id), row = (cardOf(p.lacks) as any[]).find((r) => r.words);
  assert.ok(row, JSON.stringify(p.lacks.map((r: any) => r.id))); assert.equal(row.content, '- Never promise a date'); assert.match(row.choices[0].value, /^approve:/); assert.equal(row.advice, null, 'an approval is never advised');
  const rest = (cardOf(p.lacks) as any[]).filter((r) => r !== row && r.stops === 'design').map((x) => ({ id: x.id, value: VALUE(x) })); assert.equal((await answer(id, p.print, [...rest, { id: row.id, value: 'approve:other' }])).data.code, 'answer_choice');
  ok(await answer(id, p.print, [...rest, { id: row.id, value: row.choices[0].value }])); assert.equal(ok(await me.in(id).get('/api/notes')).notes.length, 1); assert.equal((await see(id)).lacks.some((r: any) => r.words), false);
});
test('a row the agent could not mend in its rounds says why, so nobody presses for the same again', async () => {
  const id = await make('Summarise a contract', { ...ASKS, decide: [], cases: [] }), p = await see(id), left = p.lacks.filter((r: any) => r.sort === 'agent'); assert.ok(left.length); assert.ok(left.every((r: any) => r.why.length > 20), JSON.stringify(left.map((r: any) => [r.id, r.why])));
});
test('the app speaks the language the person wrote: their own words count, not a press that wrote for them, nor the Skill', async () => {
  const id = await make('ช่วยย่อสัญญาให้สั้น', { ...AGAIN, notes: [{ name: 'Prices', wants: 'ราคาที่ใช้อยู่' }] }, [{ ...EMPTY, unknown: [{ row: 'noPurpose:f1', question: 'no question' }] }]), card = cardOf((await see(id)).lacks) as any[]; assert.deepEqual([...new Set(card.map((r) => r.kind))].sort(), ['noApprover', 'noPurpose', 'toWrite']); for (const r of card) assert.match(`${r.text}|${r.why}|${r.choices.map((c: any) => c.label)}`, /[ก-๙][^|]*\|[^|]*[ก-๙]/, JSON.stringify(r));
  const talk = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures/once/talk.json'), 'utf8')); assert.equal(talk.thread.length, 10); assert.equal(personWrote(talk.thread), 'Let my own AI do it, with fewer checks'); assert.equal(personWrote(talk.thread.slice(0, 7)), 'ฉันเอง', 'a press that wrote for the person is not their language'); assert.equal(personWrote(talk.thread.slice(0, 1)), null);
});
// Real answer of Architect 3 in the exam, 30 Dec 2026: two rules contradicted each other, nobody had chosen, and a test session opened all the same
test('a question that nobody answered holds back every test of the draft, and says which; once answered it holds nothing back', async () => {
  const one = { ...ASKS, decide: ASKS.decide.slice(0, 1) }, id = await make('Summarise a contract', one, [{ ...EMPTY, unknown: [{ row: 'noPurpose:f1', question: 'What is the contract for?' }] }]), p = await see(id), q = one.decide[0]!.what;
  const session = () => me.in(id).post(`/api/studio/projects/${id}/sessions`, {}), told = await session(); assert.equal(told.status, 409); assert.ok(JSON.stringify(told.data).includes(q), JSON.stringify(told.data));
  ok(await answer(id, p.print, (cardOf(p.lacks) as any[]).map((x) => ({ id: x.id, value: x.advice ?? VALUE(x) })))); const now = await session(); assert.equal(JSON.stringify(now.data).includes(q), false, JSON.stringify(now.data).slice(0, 300));
});
test('a capability that a person took off a step stays off: on Overview, and after the Architect changes the same step', async () => {
  const id = await make('Shorten a recording', AGAIN), p = await see(id), was = toGraph(p.draft, p.canvas, {}) as any, now = structuredClone(was), able = (g: any) => standOf([], g).run.filter((i: any) => i.way === 'able').map((i: any) => i.step);
  assert.deepEqual(able(was), ['s2']); delete now.nodes.find((n: any) => n.id === 's2').capability; const { cases: _, ...draft } = backOf({ draft: p.draft, canvas: p.canvas }, was, now, {}).draft as any, { canvas } = backOf({ draft: p.draft, canvas: p.canvas }, was, now, {}) as any;
  ok(await me.in(id).post('/api/studio/draft', { base: p.seen, draft, canvas, label: 'x' })); const off = await see(id); assert.equal(off.canvas.steps.s2.capability, undefined); assert.deepEqual(able(toGraph(off.draft, off.canvas, {})), [], 'Overview asks for it no more');
  says(AGAIN, [EMPTY], { result: 'change', say: 'The name is clearer.', questions: [], cannot: [], wanted: [], ops: [{ op: 'change-step', target: 's1', after: '', step: { ...AGAIN.steps[0], name: 'Plan every cut' }, field: {}, case: {}, requirements: {}, outputs: [] }] });
  ok(await me.in(id).post('/api/architect/propose', { words: 'Make the name of the first step clearer.' })); const talk = await see(id), item = talk.thread.findLast((x: any) => x.type === 'proposal'); ok(await me.in(id).post('/api/architect/decide', { run: item.run, what: 'apply', print: item.base }));
  const end = await see(id); assert.equal(end.draft.steps[0].name, 'Plan every cut'); assert.equal(end.canvas.steps.s2.capability, undefined, 'it did not come back');
});
