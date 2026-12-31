// Recorded answers belong to one project. On a machine with projects kept outside the repo, one of them may come
// first in the list; the sample project must still read and save only its own recordings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { settle, startTestApp } from './helpers.ts';

const FAKES = path.join(ROOT, 'tests', 'fakes');

/** a made-up private project that sorts before every sample project, with an empty recorded folder */
function privateDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-private-'));
  fs.mkdirSync(path.join(dir, 'aa-private', 'brain'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'aa-private', 'recorded'));
  fs.writeFileSync(path.join(dir, 'aa-private', 'project.json'), JSON.stringify({ name: 'ส่วนตัวสมมติ', about: 'ทดสอบลำดับ', order: 0 }));
  fs.writeFileSync(path.join(dir, 'aa-private', 'brain', 'โน้ต.md'), '# โน้ต\nข้อมูลสมมติ\n');
  return dir;
}
const files = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

let app: Awaited<ReturnType<typeof startTestApp>>;
let priv: string;
before(async () => { priv = privateDir(); app = await startTestApp({ privateProjectsDir: priv }); });
after(async () => { await app.stop(); });

test('a private project first in the list: the sample project still sends jobs, runs its tests and answers Brain from its own recordings', async () => {
  assert.equal(app.context.projects()[0].id, 'aa-private', 'the private project really is first');
  const staff = (await app.login('staff')).in('customer-reply');
  const sent = await staff.post('/api/jobs', { message: 'แจกันที่สั่งไปแตกมาทั้งใบเลย เสียความรู้สึกมาก จะเอาเงินคืนวันนี้เลยได้ไหม' });
  await settle(app);
  assert.equal((await staff.get(`/api/jobs/${sent.data.id}`)).data.state, 'waiting');
  const builder = (await app.login('builder')).in('customer-reply');
  const tested = await builder.post('/api/evals', { version: 'v2' });
  assert.equal(tested.data.passed, true, JSON.stringify(tested.data.results?.filter((r: any) => !r.right)));
  assert.deepEqual(files(path.join(priv, 'aa-private', 'recorded')), [], 'nothing went into the private project');
});

test('a job with no recorded answer is set aside with what to do; after the answers are back, "try again" finishes it', async () => {
  const dir = app.context.projects().find((p) => p.id === 'customer-reply')!.recordedDir;
  fs.renameSync(dir, `${dir}-away`);
  const staff = (await app.login('staff')).in('customer-reply');
  const builder = (await app.login('builder')).in('customer-reply');
  const sent = await staff.post('/api/jobs', { message: 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก' });
  await settle(app);
  const held = (await builder.get(`/api/jobs/${sent.data.id}`)).data;
  fs.renameSync(`${dir}-away`, dir);
  assert.equal(held.state, 'held');
  assert.match(held.error, /ไม่มีคำตอบที่อัดไว้สำหรับข้อความนี้ในโปรเจกต์ "ตอบลูกค้าตามนโยบาย"/);
  assert.match(held.error, /AI ที่ใช้ได้.*กดลองใหม่/);
  assert.equal((await builder.post(`/api/jobs/${sent.data.id}/retry`)).status, 200);
  await settle(app);
  assert.equal((await staff.get(`/api/jobs/${sent.data.id}`)).data.state, 'waiting');
});

test('a real answer is saved in its own project only, never in the private one first in the list nor anywhere else', async () => {
  const token = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-token-')), 'token');
  fs.writeFileSync(token, 'not-a-real-token');
  const recording = await startTestApp({ privateProjectsDir: priv, llmMode: 'claude-local', claudeBin: path.join(FAKES, 'claude.mjs'), claudeTokenFile: token, realCallShare: 100, accountTrial: true, recordAnswers: true });
  // the pretend Claude program answers from its home folder (see tests/fakes/claude.mjs)
  fs.mkdirSync(path.join(recording.temp, 'local', 'claude-home'), { recursive: true });
  fs.writeFileSync(path.join(recording.temp, 'local', 'claude-home', 'answer.json'), JSON.stringify({ result: 'pass', reason: 'ทดสอบ' }));
  try {
    const own = recording.context.projects().find((p) => p.id === 'customer-reply')!.recordedDir;
    const before = files(own);
    const others = recording.context.projects().filter((p) => p.id !== 'customer-reply').map((p) => [p.recordedDir, files(p.recordedDir)] as const);
    const shared = files(recording.context.config.recordingsDir);
    const builder = (await recording.login('builder')).in('customer-reply');
    const tested = await builder.post('/api/evals', { version: 'v2' });
    assert.equal(tested.status, 200, JSON.stringify(tested.data));
    // the same text overwrites its recording (one file per text): look for the pretend program's answer in them
    const saved = files(own).filter((f) => fs.readFileSync(path.join(own, f), 'utf8').includes('"reason": "ทดสอบ"'));
    assert.ok(saved.length >= 10, `answers were saved in customer-reply (${saved.length})`);
    assert.ok(files(own).length >= before.length);
    for (const [dir, list] of others) assert.deepEqual(files(dir), list, `${dir} did not change`);
    assert.deepEqual(files(recording.context.config.recordingsDir), shared, 'the app folder did not change');
  } finally {
    await recording.stop();
  }
});
