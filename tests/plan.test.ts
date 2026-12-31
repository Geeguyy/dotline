// The engineer's map: every box and every to-do line comes from real data; core steps do not turn off;
// changing a step's AI makes a draft version that must pass the tests; a playground result can become a test case.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { projectOf, startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); useLive(app, 'v3'); });
after(async () => { await app.stop(); });

test('a playground result kept as a test case makes the old test result stale', async () => {
  const builder = await app.login('builder');
  const before = (await builder.get('/api/evals')).data.cases.length;
  const r = await builder.post('/api/evals/cases', { message: 'ของแตก โทร 081-234-5678', reply: 'คืนเงินให้แน่นอนค่ะ', expect: 'reject' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.doesNotMatch(r.data.added.message, /081/, 'phone numbers are masked before keeping');
  assert.equal((await builder.get('/api/evals')).data.cases.length, before + 1);
  assert.equal((await builder.post('/api/evals/cases', { message: 'ของแตก โทร 081-234-5678', reply: 'คืนเงินให้แน่นอนค่ะ', expect: 'reject' })).status, 409);
  assert.equal((await (await app.login('staff')).post('/api/evals/cases', { message: 'a', reply: 'b', expect: 'pass' })).status, 403);
});

test('the map does not lie: every step the runner switches is a built step of the map, and every built AI step has a step in the runner', async () => {
  const map = JSON.parse(fs.readFileSync(path.join(projectOf(app).dir, 'map.json'), 'utf8'));
  const flow = JSON.parse(fs.readFileSync(path.join(projectOf(app).workflowDir, 'flow.json'), 'utf8'));
  const built = new Set<string>(map.steps.flatMap((s: any) => [s.built ? s.id : null, ...(s.workflows ?? []).filter((w: any) => w.built).map((w: any) => `${s.id}/${w.id}`)]).filter(Boolean));
  for (const target of flow.steps.flatMap((s: any) => [s.mapStep, s.strictMapStep]).filter(Boolean)) assert.ok(built.has(target), `${target} runs but the map says it is not built`);
  const byRunner = new Set(flow.steps.flatMap((s: any) => [s.mapStep, s.strictMapStep]).filter(Boolean));
  for (const s of map.steps.filter((x: any) => x.built && !x.core && /AI|โค้ด/.test(x.who))) assert.ok(byRunner.has(s.id), `${s.id} is built on the map but nothing runs it`);
});
