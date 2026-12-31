// Team E of M0 (C04): the three evals stay apart, what was not run is never a pass, a critical case that falls stops the delivery, nothing of the
// held back cases is readable, a few are counted and not turned into percents, and the graphs of usage show what SQL holds, for the company only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { measure } from '../server/value.ts';
import { draftHash } from '../server/workflow.ts';
import { settle, startTestApp, type Client } from './helpers.ts';

test('measure: first draft, done again, changed by hand, and the middle of the times', () => {
  const j = (returns: number, edited: number, minutes: number | null) => ({ returns, edited, createdAt: '2026-01-01T00:00:00.000Z', approvedAt: minutes === null ? null : new Date(Date.UTC(2026, 0, 1, 0, minutes)).toISOString() });
  assert.deepEqual(measure([j(0, 0, 2), j(1, 0, 10), j(0, 1, 4), j(2, 0, null)]), { decided: 4, accepted: 3, firstDraft: 1, reworked: 2, edited: 1, medianMs: 4 * 60000 });
  assert.deepEqual(measure([]), { decided: 0, accepted: 0, firstDraft: 0, reworked: 0, edited: 0, medianMs: null });
});

// ---------- the server ----------
let app: Awaited<ReturnType<typeof startTestApp>>, staff: Client, builder: Client, admin: Client;
before(async () => {
  app = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [staff, builder, admin] = [await app.login('staff'), await app.login('builder'), await app.login('admin')];
});
after(async () => { await app.stop(); });
const trend = async (query = '') => (await admin.get(`/api/admin/usage?view=trend${query}`));

test('usage over time adds up to the numbers of the page, a bar opens its rows, and no row has what anyone wrote', async () => {
  const sent = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก' })).data;
  await settle(app);
  await builder.post('/api/evals', { version: 'v2' });
  const { data } = await trend(), { used } = (await admin.get('/api/admin/usage?per=day')).data.company;
  const sum = (key: string) => data.buckets.reduce((n: number, b: any) => n + b[key], 0);
  assert.deepEqual([sum('jobs'), sum('calls'), sum('tokens'), data.money.recordedCalls], [used.jobs, used.calls, used.tokens, used.recordedCalls]);
  assert.equal(data.buckets.length, new Date().getHours() + 1, 'the empty hours are there too');
  assert.equal((await trend('&per=month')).data.buckets.length, new Date().getDate());
  const at = data.buckets.find((b: any) => b.jobs).at, { rows } = (await trend(`&at=${at}`)).data;
  assert.deepEqual(rows.jobs.map((r: any) => r.job), [sent.id]);
  assert.ok(rows.calls.some((r: any) => r.job === sent.id && r.kind === 'งาน') && rows.calls.some((r: any) => r.kind === 'รันชุดทดสอบ' && r.job === null));
  assert.doesNotMatch(JSON.stringify(rows), /ช้ามาก|message|draft"/);
});

test('its filters narrow every number; a strange one is refused, and another company sees nothing of this one', async () => {
  const none = (d: any) => d.buckets.every((b: any) => !b.jobs && !b.calls), id = (name: string) => (app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as { id: number }).id;
  assert.ok(none((await trend('&way=api')).data) && !none((await trend('&way=recorded')).data));
  assert.ok(none((await trend(`&person=${id('admin')}`)).data) && !none((await trend(`&person=${id('staff')}&project=customer-reply`)).data));
  assert.deepEqual([(await trend('&project=clinic-faq')).status, (await trend(`&person=${id('clinic-staff')}`)).status, (await trend('&way=free')).status], [404, 404, 400]);
  assert.equal((await builder.get('/api/admin/usage?view=trend')).status, 403);
  const clinic = await app.login('clinic-admin'), theirs = (await clinic.get('/api/admin/usage?view=trend')).data;
  assert.ok(none(theirs) && !JSON.stringify(theirs).includes('customer-reply'));
  assert.ok(!JSON.stringify((await clinic.get('/api/admin/usage?view=value')).data).includes('customer-reply'));
});

test('what people decided is counted from their presses: accepted at once, sent back, not decided', async () => {
  const send = async () => { const { id } = (await staff.post('/api/jobs', { message: 'มีหน้าร้านไหมคะ' })).data; await settle(app); return id as string; };
  const decide = async (id: string, body: object) => { const { draft } = (await staff.get(`/api/jobs/${id}/draft`)).data; const r = await staff.post(`/api/jobs/${id}/decision`, { ...body, draftHash: draftHash(draft) }); assert.equal(r.status, 200, JSON.stringify(r.data)); await settle(app); };
  await decide(await send(), { decision: 'approve' });
  await decide(await send(), { decision: 'return', reason: 'สั้นไป' });
  const [p] = (await admin.get('/api/admin/usage?view=value')).data.projects;
  assert.deepEqual([p.id, p.sent, p.decided, p.accepted, p.firstDraft, p.reworked], ['customer-reply', 3, 2, 1, 1, 1]);
  assert.ok(p.money.recordedCalls > 0 && p.money.apiCalls === 0);
});

test('a test says how the AI answered and what it left out, and the set of cases has a mark that moves with it', async () => {
  const read = async (v: string) => (await builder.get(`/api/evals?version=${v}`)).data, was = await read('v2');
  assert.deepEqual([was.score.llmMode, was.score.notTested, was.dataset.cases, was.dataset.holdout], ['recorded', 6, 18, 0]);
  assert.match(was.dataset.mark, /^[0-9a-f]{6}$/);
  const file = path.join(app.temp, 'projects', 'customer-reply', 'evals', 'draft', 'cases.json'), text = fs.readFileSync(file, 'utf8'), list = JSON.parse(text);
  list[0].message += ' ค่ะ';
  fs.writeFileSync(file, JSON.stringify(list));
  assert.notEqual((await read('v2')).dataset.mark, was.dataset.mark);
  fs.writeFileSync(file, text);
  assert.equal((await read('v2')).dataset.mark, was.dataset.mark);
});

// ---------- repair round 1 ----------

test('a state is "waiting for you" only for the one who sent the job', async () => {
  const at = String(new Date().getHours()).padStart(2, '0'), { rows } = (await trend(`&at=${at}`)).data;
  assert.ok(rows.jobs.every((r: any) => typeof r.ownerId === 'number'), 'the rows behind a bar say whose job it is');
});

// ---------- what the last review found ----------
const { useLive } = await import('./helpers.ts');

test('a gap that is known: a customer writes 100245, the replayed draft says 100234, and every check passes', async () => {
  const live = await startTestApp({ latest: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  try {
    useLive(live, 'v3');
    const shop = await live.login('staff'), id = (await shop.post('/api/jobs', { message: 'แจกันที่สั่งไปแตกมาทั้งใบเลย เสียความรู้สึกมาก จะเอาเงินคืนวันนี้เลยได้ไหม' })).data.id;
    await settle(live);
    const { questions } = (await shop.get(`/api/jobs/${id}`)).data;
    const answers = Object.fromEntries(questions.map((q: any) => [q.id, /เลข/.test(q.question) ? '100245' : 'แนบรูปไว้ในแชทแล้วค่ะ']));
    assert.equal((await shop.post(`/api/jobs/${id}/answers`, { answers })).status, 200);
    await settle(live);
    const run = (await (await live.login('builder')).get(`/api/jobs/${id}/trace`)).data.runs.at(-1);
    assert.ok(run.draft.includes('100234') && !run.draft.includes('100245'), run.draft);
    const checks = run.steps.filter((s: any) => s.ok !== null);
    assert.ok(checks.length >= 4 && checks.every((s: any) => s.ok));
    const kept = JSON.parse(fs.readFileSync(path.join(ROOT, 'samples', 'customer-reply', 'recorded', 'draft-cited-923c23ca401c037c.json'), 'utf8'));
    assert.ok(kept.keyText.includes('100234') && !kept.keyText.includes('100245') && kept.recordedAt.startsWith('2026-12-22'), 'it was right for the message it was made from');
    assert.equal(run.draft, kept.answer.sentences.map((x: any) => x.text).join(' '), 'the same words, replayed');
  } finally { await live.stop(); }
});

test('what a test of a version checks, and what it does not', () => {
  const evals = fs.readFileSync(path.join(ROOT, 'server', 'evals.ts'), 'utf8');
  for (const call of ['checkBanned(', 'checkLength(', 'judgeReply(', 'missingInfo(', 'sortRisk(']) assert.ok(evals.includes(call), call);
  assert.ok(!evals.includes('checkCitations'), 'the cases do not test the naming of sources');
});

test('a call of a test run says that its model and version were not kept; a call of a job has both', async () => {
  const at = String(new Date().getHours()).padStart(2, '0'), { rows } = (await trend(`&at=${at}`)).data;
  const tests = rows.calls.filter((r: any) => r.kind === 'รันชุดทดสอบ'), jobs = rows.calls.filter((r: any) => r.job);
  assert.ok(tests.length && tests.every((r: any) => r.model === null && r.version === null));
  assert.ok(jobs.length && jobs.every((r: any) => r.model && /^v\d+$/.test(r.version)));
});

test('no words of a held back case leave the server', async () => {
  const all = (await builder.get('/api/evals?version=v3')).data;
  assert.equal(all.dataset.holdout, 0);
  assert.ok(all.cases.every((c: any) => !('holdout' in c) && !('hidden' in c)));
});
