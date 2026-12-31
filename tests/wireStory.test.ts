// What stands behind a version that waits. Who may ask, what another company sees (nothing), and that every number is what SQL and the last tests say.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { sendTry, settle, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
let staff: Client, builder: Client, admin: Client;
before(async () => {
  app = await startTestApp({ claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [staff, builder, admin] = [(await app.login('staff')).in('customer-reply'), (await app.login('builder')).in('customer-reply'), await app.login('admin')];
});
after(async () => { await app.stop(); });
const send = async (who: Client) => { const r = await who.post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก' }); assert.equal(r.status, 200, JSON.stringify(r.data)); await settle(app); return r.data.id as string; };
const run = (sql: string) => app.context.db.exec(sql);
const fields = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap(fields) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...fields(v)]) : []);

test('the evidence of a version that waits: both versions case by case, and the real jobs of each, counted', async () => {
  const mine = await send(staff); await send(builder);
  sendTry(app, 'builder', 'customer-reply', 'v2', 'ลองร่าง');
  // before the version in use was tested there is nothing to compare with, and that is what is said
  assert.equal((await builder.post('/api/evals', { version: 'v3' })).status, 200);
  const { id } = (await builder.post('/api/reviews', { version: 'v3', note: 'ถามกลับเมื่อข้อมูลขาด' })).data;
  const at = `/api/admin/reviews/${id}/evidence`;
  const first = (await admin.get(at)).data;
  assert.deepEqual([first.version, first.live, first.tested], ['v3', 'v2', null]);
  assert.ok(first.cases.every((c: any) => c.kind === 'only' && c.before === null));

  assert.equal((await builder.post('/api/evals', { version: 'v2' })).status, 200);
  const draft = (await staff.get(`/api/jobs/${mine}/draft`)).data;
  assert.equal((await staff.post(`/api/jobs/${mine}/decision`, { decision: 'return', reason: 'สั้นลง', draftHash: draft.draftHash })).status, 200);
  await settle(app);
  const { data } = await admin.get(at);
  const [asked, now] = [(await builder.get('/api/evals?version=v3')).data.latest, (await builder.get('/api/evals?version=v2')).data.latest];
  assert.equal(data.cases.length, asked.results.length);
  for (const c of data.cases) {
    const a = asked.results.find((r: any) => r.id === c.id), b = now.results.find((r: any) => r.id === c.id);
    assert.deepEqual([c.after.right, c.after.got, c.before?.right ?? null], [a.right, a.got, b?.right ?? null], c.id);
    assert.equal(c.kind, !b ? 'only' : a.right === b.right ? (a.right ? 'right' : 'wrong') : a.right ? 'better' : 'worse', c.id);
    assert.ok(c.message, c.id);
  }
  assert.ok(data.cases.some((c: any) => c.kind === 'only') && data.cases.some((c: any) => c.kind === 'right'));
  assert.deepEqual(data.jobs, [{ version: 'v3', jobs: 0, sentBack: 0 }, { version: 'v2', jobs: 2, sentBack: 1 }], 'the trial job is not counted');

  assert.ok(!data.cases.some((c: any) => c.kind === 'gone'), 'the newer version has every step');

  // a side that got worse is said to be worse
  const row = app.context.db.prepare("SELECT id, results FROM eval_runs WHERE version = 'v3' ORDER BY run_at DESC LIMIT 1").get() as { id: string; results: string };
  const results = JSON.parse(row.results), both = results.find((r: any) => now.results.some((x: any) => x.id === r.id && x.right));
  app.context.db.prepare('UPDATE eval_runs SET results = ? WHERE id = ?').run(JSON.stringify(results.map((r: any) => (r.id === both.id ? { ...r, right: false } : r))), row.id);
  assert.deepEqual((await admin.get(at)).data.cases.filter((c: any) => c.kind === 'worse').map((c: any) => c.id), [both.id]);
  app.context.db.prepare('UPDATE eval_runs SET results = ? WHERE id = ?').run(row.results, row.id);
  // the other way round: with v3 in use, going to v2 takes steps away, and their cases say so
  app.context.db.prepare("UPDATE version_reviews SET version = 'v2' WHERE id = ?").run(id);
  useLive(app, 'v3');
  const back = (await admin.get(at)).data;
  assert.deepEqual(back.cases.filter((c: any) => c.kind === 'gone').map((c: any) => [c.id, c.after]), data.cases.filter((c: any) => c.kind === 'only').map((c: any) => [c.id, null]));
  app.context.db.prepare("UPDATE version_reviews SET version = 'v3' WHERE id = ?").run(id);
  useLive(app, 'v2');
});

test('the evidence is for the admin of that company alone, and only while the request is undecided', async () => {
  const [request] = (await admin.get('/api/admin/reviews')).data.waiting, at = `/api/admin/reviews/${request.id}/evidence`;
  assert.equal((await staff.get(at)).status, 403);
  assert.equal((await builder.get(at)).status, 403);
  assert.equal((await (await app.login('clinic-admin')).get(at)).status, 404, 'another company\'s request does not exist');
  assert.equal((await (await app.login('owner')).get(at)).status, 404);
  for (const id of ['0', 'x', '999']) assert.equal((await admin.get(`/api/admin/reviews/${id}/evidence`)).status, 404);
  assert.equal((await admin.post(`/api/admin/reviews/${request.id}/live`, { against: request.live })).status, 200);
  assert.equal((await admin.get(at)).status, 404);
  useLive(app, 'v2');
});
