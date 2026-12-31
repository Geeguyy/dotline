// What the tester met on 28 Dec 2026, each a test (made-up names): a check first with no source is a lack with a one-press mend; a brief that forbids sending is not refused by the stand-in;
// a saved requirement does not look missing; the limit 60 → 80 by chat, where the case "61 must FAIL" changes only when a person ticks it.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, startTestApp, type Client } from './helpers.ts';

const HEADLINE = 'Headline checker: trim the input; 1–60 characters PASS, empty or >60 FAIL; return count and reason.';
let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, mine: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); maker = await app.login('builder2'); mine = maker.in(ok(await maker.post('/api/projects', { name: 'หัวข้อข่าว', about: 'x', from: 'draft' })).id); });
after(async () => { await app.stop(); });
const value = async (p: string) => ok(await mine.get(`/api/project-files/${mine.project}`)).files[p]?.value;
const result = async (text: string) => /Result: (PASS|FAIL)/.exec(ok(await mine.post('/api/draft/try', { input: { f1: text } })).draft)?.[1];

test('the tester\'s draft: a check as the first step with no source is a lack with a one-press mend; after it 60 passes and 61 fails', async () => {
  await layFiles(maker, mine.project, { 'draft/form.json': { fields: [{ id: 'f1', name: 'Headline', kind: 'text', must: false }] }, 'draft/flow.json': { steps: [{ id: 's1', name: 'ตรวจความยาว', who: 'code', kind: 'check', check: [{ rule: 'length', max: 60 }] }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'ว่าง', given: '', input: { f1: '' }, empty: true, expect: 'x', off: null }] } });
  const lacks = ok(await mine.get('/api/draft')).lacks, lack = lacks.find((l: any) => l.mend); assert.equal(lacks.length, 1, JSON.stringify(lacks));
  assert.match(lack.words, /ยังไม่มีขั้นไหนก่อนหน้าที่ให้คำตอบ/); assert.deepEqual(lack.mend, { step: 's1', input: 'from', from: 'field:f1', words: 'ให้อ่านช่อง "Headline"' });
  ok(await mine.post('/api/architect/mend', lack.mend));
  assert.deepEqual(ok(await mine.get('/api/draft')).lacks, []); assert.equal((await value('draft/flow.json')).steps[0].from, 'field:f1');
  const [sixty, sixtyOne] = [ok(await mine.post('/api/draft/try', { input: { f1: 'ก'.repeat(60) } })), ok(await mine.post('/api/draft/try', { input: { f1: 'ก'.repeat(61) } }))];
  assert.deepEqual([sixty.steps[0].ok, sixtyOne.steps[0].ok], [true, false]);
  assert.equal((await mine.post('/api/architect/mend', { step: 's1', input: 'from', from: 'field:nope' })).status, 400, 'only a field that is there');
});

test('the stand-in does not refuse a brief that forbids sending; one that needs sending it still cannot do', async () => {
  for (const brief of ['ร่างคำตอบอีเมลถึงลูกค้าจากข้อความที่ได้รับ ให้หัวหน้าอ่านก่อนใช้ ห้ามส่งอีเมลเอง', 'Draft a reply to the message a customer sent, for the shop lead to read first. Do not send it: ไม่ต้องส่งอีเมลหาลูกค้า']) {
    const d = ok(await mine.post('/api/architect/draft', { brief, simulated: true })); assert.notEqual(d.result, 'cannot', `${brief}: ${JSON.stringify(d.cannot)}`);
  }
  assert.equal(ok(await mine.post('/api/architect/draft', { brief: 'ส่งอีเมลหาลูกค้าทุกเช้าแล้วโอนเงินคืนให้เอง', simulated: true })).result, 'cannot');
});

test('60 → 80 by chat: the row "61 must FAIL → PASS" waits for a tick; without it the case fails and says why; with it 0 FAIL, 60, 61, 80 PASS, 81 FAIL', async () => {
  const d = ok(await mine.post('/api/architect/draft', { brief: HEADLINE, simulated: true }));
  await layFiles(maker, mine.project, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields }, 'draft/cases.json': { cases: d.cases }, 'draft/talk.json': { requirements: d.requirements, thread: [{ who: 'agent', kind: 'built' }] } });
  const ask = async () => ok(await mine.post('/api/architect/change', { words: 'change the limit to 80', simulated: true }));
  const c = await ask(), guard = c.rows.filter((r: any) => r.guard && !r.refused);
  assert.deepEqual(c.rows.map((r: any) => r.op), ['change-step', 'change-case', 'add-case', 'add-case'], JSON.stringify(c.rows));
  assert.match(c.rows[0].words, /most: 60 → 80/); assert.equal(guard.length, 1); assert.match(guard[0].words, /61[\s\S]*Result: FAIL[\s\S]*Result: PASS/, 'the expected result on a line of its own');
  // not ticked: the limit moves, the expectation stays, and the case says why it fails
  ok(await mine.post('/api/architect/apply', { run: c.runId, ticked: [], print: c.print }));
  const t1 = ok(await mine.post('/api/architect/test', { run: c.runId }));
  assert.deepEqual(t1.failed.map((f: any) => f.name), ['61 ตัวอักษร']); assert.match(t1.failed[0].why, /Result: FAIL/, 'the page says why');
  ok(await mine.post('/api/architect/undo', { run: c.runId }));
  const c2 = await ask(), n = c2.rows.find((r: any) => r.guard && !r.refused).n;
  ok(await mine.post('/api/architect/apply', { run: c2.runId, ticked: [n], print: c2.print }));
  const t2 = ok(await mine.post('/api/architect/test', { run: c2.runId }));
  assert.deepEqual([t2.passed, t2.of, t2.evidence], [6, 6, 'code'], JSON.stringify(t2.failed));
  assert.deepEqual([await result(''), await result('x'.repeat(60)), await result('x'.repeat(61)), await result('x'.repeat(80)), await result('x'.repeat(81))], ['FAIL', 'PASS', 'PASS', 'PASS', 'FAIL']);
  assert.deepEqual((await value('draft/talk.json')).thread.filter((x: any) => x.kind === 'change').map((x: any) => x.state), ['undone', 'applied'], 'the talk is as it was left');
});
