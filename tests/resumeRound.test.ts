// A round stops at any step and goes on from it: after a stop of the app, after a person, after a long task. A step that passed never runs again.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AskResult } from '../server/llm.ts';
import { recoverInterrupted } from '../server/queue.ts';
import { KINDS } from '../server/steps/kinds.ts';
import { getVersion } from '../server/versions.ts';
import { executeSteps, goOn, openRun } from '../server/workflow.ts';
import { projectOf, settle, startTestApp, useLive } from './helpers.ts';
import fs from 'node:fs';
import path from 'node:path';

let app: Awaited<ReturnType<typeof startTestApp>>;
const asked: string[] = [];
const answer = (request: any): AskResult => { asked.push(request.purpose); return {
  answer: request.purpose === 'judge' ? { result: 'pass', reason: 'ได้' } : request.purpose === 'risk' ? { risk: 'normal', reason: 'ทั่วไป' } : { sentences: [{ text: 'ทีมงานจะแจ้งภายใน 1 วันทำการค่ะ', source: 'นโยบายร้าน: ส่งช้า' }] },
  tokensIn: 7, tokensOut: 3, ms: 1, mode: 'claude-local', brand: 'claude', effort: 'low', model: 'm', note: '', command: '', sent: { system: request.system, prompt: request.prompt } }; };
/** puts steps into the flow of the test's own project; gives the way back */
function withFlow(change: (steps: any[]) => any[]): () => void {
  const file = path.join(projectOf(app).workflowDir, 'flow.json'), was = fs.readFileSync(file, 'utf8'), flow = JSON.parse(was);
  fs.writeFileSync(file, JSON.stringify({ ...flow, steps: change(flow.steps) }));
  return () => fs.writeFileSync(file, was);
}
const rows = (job: string) => app.context.db.prepare('SELECT steps.step, steps.ok, runs.round, runs.state FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = ? ORDER BY steps.id').all(job) as { step: string; ok: number | null; round: number; state: string }[];
before(async () => { app = await startTestApp({ realCallShare: null }); useLive(app, 'v3'); app.context.llm = { ...app.context.llm, mode: 'claude-local', ask: (r) => Promise.resolve(answer(r)) }; });
after(async () => { await app.stop(); });

test('the app stops in the middle of a round: the round goes on after the last step that ended, and the AI is not asked for it again', async () => {
  const staff = await app.login('staff'), { db } = app.context;
  // the worker is stopped inside the length check: what ended before it is kept
  const usual = KINDS['check-length']; let stop = () => {}, reached = () => {};
  const there = new Promise<void>((r) => { reached = r; });
  KINDS['check-length'] = async () => { reached(); await new Promise<void>((r) => { stop = r; }); throw new Error('the app is gone'); };
  const { id } = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100901' })).data;
  await there;
  const kept = openRun(db, id)!, before = rows(id).map((r) => r.step), calls = asked.length;
  assert.equal(kept.at_step, 'length');
  assert.ok(before.includes('draft') && !before.includes('length'), 'every step that ended has its row already');
  // the rows as they are now are what a killed app leaves; the one that is still running here is let go afterwards
  const run = db.prepare('SELECT * FROM runs WHERE id = ?').get(kept.id) as Record<string, any>;
  stop(); await settle(app);
  KINDS['check-length'] = usual;
  db.prepare("DELETE FROM steps WHERE run_id = ? AND failed = 1").run(kept.id);
  db.prepare("UPDATE runs SET state = 'running', at_step = ?, wait = NULL, kept = ?, error = NULL, ended_at = NULL WHERE id = ?").run(run.at_step, run.kept, kept.id);
  db.prepare("UPDATE jobs SET state = 'running' WHERE id = ?").run(id);
  assert.equal(recoverInterrupted(app.context), 1);
  app.context.queue.kick(); await settle(app);
  const all = rows(id);
  assert.deepEqual([(await staff.get(`/api/jobs/${id}`)).data.state, new Set(all.map((r) => r.round)).size, all[0].state], ['waiting', 1, 'done']);
  assert.equal(new Set(all.map((r) => r.step)).size, all.length, 'no step has two rows');
  assert.deepEqual(asked.slice(calls), ['judge'], 'only the AI step that had not run was asked');
});

test('a gate in the middle: the job waits, and what the person passed goes on with the steps after it', async () => {
  const back = withFlow((steps) => [...steps.filter((s) => s.kind !== 'gate'), { id: 'first', name: 'หัวหน้าอ่าน', kind: 'gate' }, { id: 'last-check', name: 'ความยาวอีกครั้ง', kind: 'check-length' }, { id: 'approve', name: 'คนอ่านก่อนส่ง', kind: 'gate' }]);
  try {
    const staff = await app.login('staff'), { db } = app.context, { id } = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100902' })).data;
    await settle(app);
    assert.deepEqual([(await staff.get(`/api/jobs/${id}`)).data.state, openRun(db, id)?.wait, openRun(db, id)?.at_step], ['waiting', 'person', 'first']);
    const calls = asked.length, project = projectOf(app);
    goOn({ ...app.context, project }, id, getVersion(project.workflowDir, 'v3'), { draft: 'คำที่หัวหน้าแก้ค่ะ' });
    assert.throws(() => goOn({ ...app.context, project }, id, getVersion(project.workflowDir, 'v3'), {}), /ไม่ได้หยุดรอ/, 'passed once');
    app.context.queue.kick(); await settle(app);
    const all = rows(id), draft = (await staff.get(`/api/jobs/${id}/draft`)).data;
    assert.deepEqual(all.slice(-3).map((r) => r.step), ['first', 'last-check', 'approve']);
    assert.deepEqual([draft.draft, openRun(db, id), asked.length], ['คำที่หัวหน้าแก้ค่ะ', undefined, calls]);
  } finally { back(); }
});

test('a long task: the worker takes the next job, a restart leaves the task alone, and its result goes on', async () => {
  KINDS['test-task'] = () => ({ wait: 'task' });
  const back = withFlow((steps) => { const at = steps.findIndex((s) => s.kind === 'check-length'); return steps.toSpliced(at, 0, { id: 'long', name: 'งานยาว', kind: 'test-task' }); });
  try {
    const staff = await app.login('staff'), { db } = app.context, send = async (n: number) => (await staff.post('/api/jobs', { message: `ของยังไม่ถึงเลย เลขคำสั่งซื้อ ${n}` })).data.id as string;
    const [one, two] = [await send(100903), await send(100904)];
    await settle(app);
    assert.deepEqual([one, two].map((id) => [openRun(db, id)?.wait, (db.prepare('SELECT state FROM jobs WHERE id = ?').get(id) as any).state]), [['task', 'running'], ['task', 'running']]);
    assert.equal(recoverInterrupted(app.context), 0, 'whoever runs the task says when it is done');
    const project = projectOf(app);
    goOn({ ...app.context, project }, one, getVersion(project.workflowDir, 'v3'), { row: { ok: true, detail: 'เสร็จ', output: 'clip.mp4', ms: 42 } }, 'running');
    app.context.queue.kick(); await settle(app);
    assert.equal((await staff.get(`/api/jobs/${one}`)).data.state, 'waiting');
    assert.equal(rows(one).filter((r) => r.step === 'long').length, 1, 'its row is written when it is done');
    assert.equal((db.prepare('SELECT state FROM jobs WHERE id = ?').get(two) as any).state, 'running');
  } finally { back(); delete KINDS['test-task']; }
});

test('a try has nobody to wait for: it goes through the gates to the end', async () => {
  const back = withFlow((steps) => [{ id: 'early', name: 'ดูก่อน', kind: 'gate' }, ...steps]);
  try {
    const project = projectOf(app), context = { ...app.context, project }, version = getVersion(project.workflowDir, 'v3');
    assert.equal((await executeSteps(context, { message: 'เลขคำสั่งซื้อ 100905', version })).waiting?.step, 'early');
    const all = await executeSteps(context, { message: 'เลขคำสั่งซื้อ 100905', version, passWaits: true });
    assert.deepEqual([all.waiting, all.steps.at(-1)?.kind, all.passed], [null, 'gate', true]);
  } finally { back(); }
});
