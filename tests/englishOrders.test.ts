// The reply sample's version with English orders stands beside the locked one: the locked one is untouched, the new one is smaller, catches a wrong order number by code, and the page compares them on
// real calls only, with no word about which is better while too few cases were run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { newId } from '../server/util.ts';
import { getVersion, printNow } from '../server/versions.ts';
import { projectOf, settle, startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, staff: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => { app = await startTestApp({ latest: true }, { withFourth: true }); maker = (await app.login('builder')).in('customer-reply'); staff = (await app.login('staff')).in('customer-reply'); });
after(async () => { await app.stop(); });

test('the locked version keeps its orders, its file and its print; only the new one has another', () => {
  const project = projectOf(app), v3 = getVersion(project.workflowDir, 'v3'), v4 = getVersion(project.workflowDir, 'v4');
  assert.match(v3.config.prompt, /ร่างคำตอบ/); assert.doesNotMatch(v4.config.prompt, /[\u0E00-\u0E7F]/);
  // the print that M0's own code wrote down when v3 passed its test there (tests/fixtures/m0); read from a copy, so that the fixture stays as it is
  const copy = path.join(app.temp, 'm0.db'); fs.copyFileSync(path.join(ROOT, 'tests/fixtures/m0/data/touchstone.db'), copy);
  const db = new DatabaseSync(copy), was = (db.prepare("SELECT fingerprint AS f FROM eval_runs WHERE version = 'v3' AND passed = 1 LIMIT 1").get() as { f: string }).f; db.close();
  assert.equal(printNow(project, v3), was, 'the test that v3 passed is still the test of v3');
  assert.notEqual(printNow(project, v4), was);
  assert.deepEqual(v4.notes, v3.notes, 'the same policy');
});

test('100245 that comes back as 100234 is caught by code, and the person is told which number', async () => {
  useLive(app, 'v4', 'customer-reply');
  const { id } = ok(await staff.post('/api/jobs', { message: 'แจกันที่สั่งไปแตกมา ขอเงินคืนค่ะ แนบรูปแล้ว เลขคำสั่งซื้อ 100245', requestId: newId('q') })); await settle(app);
  const draft = ok(await staff.get(`/api/jobs/${id}/draft`)), steps = app.context.db.prepare('SELECT steps.* FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = ? ORDER BY position').all(id) as any[];
  const caught = steps.find((s) => s.kind === 'check' && /100234/.test(`${s.detail} ${s.output_text}`));
  assert.ok(caught, `caught: ${JSON.stringify(steps.map((s) => [s.kind, s.ok, s.detail]))}`);
  assert.equal(caught.ok, 0); assert.match(JSON.stringify(draft), /100234/);
});
