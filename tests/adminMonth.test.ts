// The use and the money the admin reads: the days of the server add up to its sums, money too.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp, useLive, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, admin: Client;
before(async () => { app = await startTestApp({ latest: true, trialLogin: true }); useLive(app, 'v2'); admin = await app.login('admin'); });
after(() => app.stop());

test('the server: the money of each day is what was paid on an API way, calls without a price are counted beside it, and the days add up to the sum', async () => {
  const { db } = app.context, who = (db.prepare("SELECT id FROM users WHERE username = 'builder'").get() as any).id, add = (mode: string, cost: number, at = new Date().toISOString()) => db.prepare("INSERT INTO other_ai_calls (user_id, project, kind, failed, llm_mode, tokens_in, tokens_out, cost_usd, ms, created_at) VALUES (?, 'customer-reply', 'try', 0, ?, 5, 5, ?, 1, ?)").run(who, mode, cost, at);
  add('claude-api', 0.25); add('claude-api', 0); add('openai-api', 0.5); add('claude-local', 3); add('recorded', 0);
  const { buckets, money } = (await admin.get('/api/admin/usage?view=trend&per=month')).data, last = buckets.at(-1), sum = (k: string) => buckets.reduce((n: number, b: any) => n + b[k], 0);
  assert.deepEqual([last.usd, last.unknown], [0.75, 1], 'an account and a recorded answer are no money paid'); assert.deepEqual([sum('usd'), sum('unknown')], [money.apiUsd, money.apiUnknown]); assert.ok(buckets.every((b: any) => typeof b.usd === 'number'));
});

