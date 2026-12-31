// The AI account of this machine is its owner's (D01, M1-5): work of a company never goes there, whoever sends it, whatever a version, a setting or a page says.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { realCallsMade } from '../server/ai/realCalls.ts';
import { ROOT } from '../server/config.ts';
import { settle, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => {
  app = await startTestApp({ latest: true, llmMode: 'claude-local', madeMode: 'claude-local', claudeBin: path.join(ROOT, 'tests', 'fakes', 'claude.mjs'), claudeTokenFile: path.join(ROOT, 'package.json'), realCallShare: 50 });
  const home = path.join(app.temp, 'local', 'claude-home');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'answer.json'), '{"answer":"x"}');
});
after(async () => { await app.stop(); });

test('a job, a try and a question of every role are refused before a call is made, in words', async () => {
  const [staff, builder, admin] = await Promise.all((['staff', 'builder', 'admin'] as const).map((n) => app.login(n)));
  const { id } = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100901' })).data;
  await settle(app);
  const seen = (await builder.in('customer-reply').get(`/api/jobs/${id}`)).data;
  assert.deepEqual([seen.state, /เป็นของเจ้าของแอป/.test(seen.error)], ['held', true]);
  assert.doesNotMatch((await staff.get(`/api/jobs/${id}`)).data.error, /Claude|เจ้าของแอป/);
  const tried = (await builder.in('customer-reply').post('/api/workflows/draft/try', { version: 'v2', message: 'ของยังไม่ถึง' })).data;
  assert.match(tried.stopped.why, /เป็นของเจ้าของแอป/);
  assert.equal(realCallsMade(app.context.config, 'claude'), 0);
});
test('outside a company, with a share, it answers: the one who runs the machine', async () => {
  const r = await app.context.llm.ask({ purpose: 'step', system: 's', prompt: 'p', schema: {}, model: 'claude-sonnet-5-6', effort: 'low', recordKey: 'k', route: { brand: 'claude', way: 'account' } });
  assert.deepEqual([r.mode, realCallsMade(app.context.config, 'claude')], ['claude-local', 1]);
});
