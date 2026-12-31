// A test result says what it did not cover: cases about a step the version does not have are named with the reason,
// on every page that shows a result, so 12/12 of v2 is not read as the same exam as 18/18 of v3.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { projectOf, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let builder: Client, admin: Client;
before(async () => {
  app = await startTestApp();
  [builder, admin] = [await app.login('builder'), await app.login('admin')];
  for (const version of ['v2', 'v3']) await builder.post('/api/evals', { version });
});
after(async () => { await app.stop(); });

const MISSED = 'อีก 6 เคสไม่ได้สอบ เพราะ v2 ไม่มีขั้นนั้น';
const cases = () => JSON.parse(fs.readFileSync(projectOf(app).casesFile, 'utf8')) as { id: string; step?: string }[];

test('every case is either tested or listed as not tested with the step that is missing', async () => {
  const v2 = (await builder.get('/api/evals?version=v2')).data;
  assert.deepEqual([v2.score.right, v2.score.total, v2.score.missed], [12, 12, MISSED]);
  assert.deepEqual([...v2.latest.results, ...v2.notCovered].map((r: any) => r.id).sort(), cases().map((c) => c.id).sort());
  const stepOf = Object.fromEntries(cases().map((c) => [c.id, c.step]));
  for (const c of v2.notCovered) assert.equal(c.why, `v2 ไม่มีขั้น "${stepOf[c.id] === 'info' ? 'ข้อมูลครบไหม' : 'คัดความเสี่ยง'}"`);
  const v3 = (await builder.get('/api/evals?version=v3')).data;
  assert.deepEqual([v3.score.right, v3.score.total, v3.score.missed, v3.notCovered], [18, 18, '', []]);
});

test('versions, project cards, the map, the to-do list, the builders and the admin\'s review all say it', async () => {
  useLive(app, 'v2');
  const { versions } = (await builder.get('/api/workflows/draft')).data;
  assert.deepEqual(['v2', 'v3'].map((id) => versions.find((v: any) => v.id === id).test.missed), [MISSED, '']);
  assert.equal((await builder.get('/api/projects')).data.find((p: any) => p.id === 'customer-reply').test.missed, MISSED);
  // a newer version without those steps, sent to the admin
  const { id } = (await builder.put('/api/workflows/draft', { basedOn: 'v2', changes: { maxLength: 400 }, why: 'สั้นลง' })).data;
  await builder.post('/api/evals', { version: id });
  const missed = MISSED.replace('v2', id);
  await builder.post('/api/reviews', { version: id, note: 'สั้นลง' });
  assert.equal((await admin.get('/api/admin/reviews')).data.waiting[0].test.missed, missed);
});

test('an old result says which cases came after it, apart from those the version has no step for', async () => {
  const kept = app.context.db.prepare("SELECT id, results FROM eval_runs WHERE version = 'v2' ORDER BY run_at DESC LIMIT 1").get() as { id: string; results: string };
  app.context.db.prepare("UPDATE eval_runs SET results = ?, fingerprint = 'old' WHERE id = ?").run(JSON.stringify(JSON.parse(kept.results).slice(0, 9)), kept.id);
  const { score, latest } = (await builder.get('/api/evals?version=v2')).data;
  assert.deepEqual([score.fresh, score.right, score.total, score.missed], [false, 9, 9, `${MISSED} · อีก 3 เคสเพิ่มมาหลังทดสอบ`]);
  assert.equal(latest.addedAfter.length, 3);
});
