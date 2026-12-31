// Three drafts a job for every version: one whose file names no limit (v1, v2) has the usual 3, one that names its own keeps it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { projectOf, settle, startTestApp, useLive, type Client } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { versionDiff } from '../server/versionDiff.ts';
import { getVersion } from '../server/versions.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client;
before(async () => { app = await startTestApp(); [staff, builder] = [await app.login('staff'), await app.login('builder')]; });
after(async () => { await app.stop(); });

const LATE = 'สั่งของไปตั้งแต่อาทิตย์ก่อน ยังไม่ถึงเลย ช้ามาก';
const send = async () => { const id = (await staff.post('/api/jobs', { message: LATE })).data.id as string; await settle(app); return id; };
const draftOf = async (id: string) => (await staff.get(`/api/jobs/${id}/draft`)).data;
const sendBack = async (id: string) => {
  const r = await staff.post(`/api/jobs/${id}/decision`, { decision: 'return', reason: 'สั้นลง', draftHash: (await draftOf(id)).draftHash });
  await settle(app);
  return r;
};

test('v2, whose file names no limit: three drafts, then only approve or edit stay', async () => {
  useLive(app, 'v2');
  const id = await send();
  for (const n of [1, 2]) {
    const d = await draftOf(id);
    assert.deepEqual([d.rounds.length, d.roundLimit, d.canReturn], [n, 3, true]);
    assert.equal((await sendBack(id)).status, 200);
  }
  const third = await draftOf(id);
  assert.deepEqual([third.rounds.length, third.roundLimit, third.canReturn], [3, 3, false]);
  const fourth = await sendBack(id);
  assert.equal(fourth.status, 409);
  assert.match(fourth.data.error, /ครบ 3 รอบแล้ว/);
  assert.equal((await staff.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: third.draftHash })).data.state, 'approved');
});

test('a job already past three rounds keeps every draft and offers only approve or edit', async () => {
  useLive(app, 'v2');
  const id = await send();
  const add = app.context.db.prepare("INSERT INTO runs (id, job_id, round, workflow, version, notes_used, llm_mode, state, draft, passed, started_at) SELECT ?, job_id, ?, workflow, version, notes_used, llm_mode, 'done', draft || ?, passed, started_at FROM runs WHERE job_id = ? AND round = 1");
  for (const n of [2, 3, 4, 5]) add.run(`R-${id}-${n}`, n, ` (${n})`, id);
  const d = await draftOf(id);
  assert.deepEqual([d.rounds.length, d.canReturn], [5, false]);
  assert.match(d.draft, /\(5\)$/);
  assert.equal((await sendBack(id)).status, 409);
  const edit = await staff.post(`/api/jobs/${id}/decision`, { decision: 'edit', text: 'ทีมงานจะตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการค่ะ', draftHash: d.draftHash });
  assert.equal(edit.data.state, 'approved', JSON.stringify(edit.data));
});

test('a limit written in a version still wins, and what changed between versions says the true limits', async () => {
  const dir = projectOf(app).workflowDir;
  const made = await builder.put('/api/workflows/draft', { basedOn: 'v2', changes: { maxRounds: 1 }, why: 'รอบเดียว' });
  useLive(app, made.data.id);
  assert.deepEqual((({ roundLimit, canReturn }) => [roundLimit, canReturn])(await draftOf(await send())), [1, false]);
  const rounds = (from: string | null, to: string) => versionDiff(from ? getVersion(dir, from) : null, getVersion(dir, to), null).filter((c) => c.label === 'ให้แก้ได้กี่รอบ').map((c) => [c.before, c.after]);
  assert.deepEqual(rounds('v2', 'v3'), [], 'v2 and v3 both give 3');
  assert.deepEqual(rounds('v2', made.data.id), [['3 รอบ', '1 รอบ']]);
  assert.deepEqual(rounds(null, 'v2'), [['(ไม่มี)', '3 รอบ']], 'the first version of a project brings its limit');
  assert.ok(!JSON.parse(fs.readFileSync(path.join(dir, 'v2.json'), 'utf8')).config.maxRounds, 'the file was not touched');
});
