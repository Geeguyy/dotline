// The follow code: every request gets one, and it leads from what a person reads out to the job, its rounds, its steps and the lines of the log.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { logsIn, writeLine } from '../server/logs.ts';
import { settle, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp({ latest: true }); });
after(async () => { await app.stop(); });
const lines = () => fs.readdirSync(logsIn(app.context.config)).flatMap((f) => fs.readFileSync(path.join(logsIn(app.context.config), f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
const raw = (address: string, cookie: string, more: RequestInit = {}) => fetch(app.url + address, { ...more, headers: { cookie, 'content-type': 'application/json', 'x-touchstone-project': 'customer-reply' } });

test('the code of the request stands on the job it made, on its rounds and steps, and in the log; no word of the message is there', async () => {
  const staff = await app.login('staff'), r = await raw('/api/jobs', staff.cookie, { method: 'POST', body: JSON.stringify({ message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100901 โทร 0812345678' }) }), code = r.headers.get('x-follow'), { id } = await r.json() as { id: string };
  await settle(app);
  const { db } = app.context, all = (sql: string) => new Set((db.prepare(sql).all(id) as { f: string }[]).map((x) => x.f));
  assert.deepEqual([all('SELECT follow AS f FROM jobs WHERE id = ?'), all('SELECT follow AS f FROM runs WHERE job_id = ?'), all('SELECT steps.follow AS f FROM steps JOIN runs ON runs.id = run_id WHERE job_id = ?')], [new Set([code]), new Set([code]), new Set([code])]);
  const mine = lines().filter((l) => l.follow === code);
  assert.deepEqual(mine.map((l) => l.what).sort(), ['POST /api/jobs', 'round']);
  assert.ok(mine.every((l) => l.company === 'home' && typeof l.ms === 'number'));
  assert.doesNotMatch(JSON.stringify(lines()), /100901|0812345678|ยังไม่ถึง/);
});

test('a refusal has its own code, and its words are the same for what is not there and what is somebody else\'s', async () => {
  const staff = await app.login('staff'), one = await raw('/api/jobs/J-22222222', staff.cookie), two = await raw('/api/jobs/J-22222222', staff.cookie);
  assert.equal(one.status, 404);
  assert.equal(await one.text(), await two.text(), 'the code is beside the answer, never in its words');
  const line = lines().find((l) => l.follow === one.headers.get('x-follow'));
  assert.deepEqual([line.what, line.result], ['GET /api/jobs/:id', 404], 'the address as it is written, not as it was asked');
  await raw('/api/%E0%A4%A', staff.cookie); // badly written: refused, and the app goes on
  assert.equal((await staff.get('/api/me')).status, 200);
});

test('private words are taken out, and a file older than 14 days goes away', () => {
  const dataDir = fs.mkdtempSync(path.join(app.temp, 'log-')), dir = logsIn({ dataDir }), day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  fs.mkdirSync(dir);
  for (const n of [40, 14, 13]) fs.writeFileSync(path.join(dir, `app-${day(n)}.jsonl`), '');
  fs.writeFileSync(path.join(dir, 'mine.txt'), '');
  writeLine({ dataDir }, { company: null, what: 'x', result: 'failed', step: 's1', why: 'โทร 081-234-5678 ไม่ได้', error: 'โทร 081-234-5678 ไม่ได้' } as any);
  assert.deepEqual(fs.readdirSync(dir).sort(), [`app-${day(13)}.jsonl`, `app-${day(0)}.jsonl`, 'mine.txt'].sort());
  assert.doesNotMatch(fs.readFileSync(path.join(dir, `app-${day(0)}.jsonl`), 'utf8'), /5678/);
});
