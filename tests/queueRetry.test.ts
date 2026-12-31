// An AI that does not answer: tried again at most 2 more times, then set aside; the next job in line still finishes.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AskResult } from '../server/llm.ts';
import { settle, startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp({ aiTimeoutMs: 40 }); useLive(app, 'v3'); });
after(async () => { await app.stop(); });

const HANGS = 'ไม่ตอบ';
const answer = (request: any): AskResult => ({
  answer: request.purpose === 'judge' ? { result: 'pass', reason: 'ได้' } : request.purpose === 'risk' ? { risk: 'normal', reason: 'ทั่วไป' }
    : { sentences: [{ text: 'ทีมงานจะตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการค่ะ', source: 'นโยบายร้าน: ส่งช้า' }] },
  tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-local', brand: 'claude', effort: 'low', model: 'm', note: '', command: '', sent: { system: '', prompt: '' },
});

test('an AI that never answers: 3 tries, then set aside with the reason; the next job still finishes; an engineer puts it back', async () => {
  const calls: string[] = [];
  const real = app.context.llm;
  app.context.llm = { ...real, mode: 'claude-local', ask: (request) => {
    calls.push(request.recordKey);
    return request.recordKey.includes(HANGS) ? new Promise(() => {}) : Promise.resolve(answer(request));
  } };
  const staff = await app.login('staff');
  const builder = await app.login('builder');
  const stuck = await staff.post('/api/jobs', { message: `สินค้า${HANGS} ยังไม่ถึง เลขคำสั่งซื้อ 100900` });
  const next = await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย เลขคำสั่งซื้อ 100901' });
  await settle(app);
  const held = (await staff.get(`/api/jobs/${stuck.data.id}`)).data;
  assert.equal(held.state, 'held');
  assert.equal(held.attempts, 3);
  assert.equal(calls.filter((k) => k.includes(HANGS)).length, 3, 'asked 3 times, no more');
  assert.match(held.error, /พักไว้/);
  assert.doesNotMatch(held.error, /Claude|claude/, 'the user reads no brand');
  assert.match((await builder.get(`/api/jobs/${stuck.data.id}`)).data.error, /ลอง 3 ครั้ง AI ไม่ตอบทุกครั้ง/);
  assert.equal((await staff.get(`/api/jobs/${next.data.id}`)).data.state, 'waiting', 'the next job did not wait for the stuck one');

  assert.equal((await staff.post(`/api/jobs/${stuck.data.id}/retry`)).status, 403, 'a user cannot put it back');
  app.context.llm = { ...real, mode: 'claude-local', ask: (request) => Promise.resolve(answer(request)) };
  const back = await builder.post(`/api/jobs/${stuck.data.id}/retry`);
  assert.equal(back.status, 200);
  await settle(app);
  const done = (await staff.get(`/api/jobs/${stuck.data.id}`)).data;
  assert.equal(done.state, 'waiting');
  assert.equal(done.error, null);
  app.context.llm = real;
});
