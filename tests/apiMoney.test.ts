// The money limit of the paid API ways, against a pretend API server: no real AI is called and no money is spent.
// What must hold: an unpriced model is not called; the most a call could cost is held before it goes out;
// two questions at once cannot pass the limit together; a failure or time-out counts the held amount, not 0.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { guardOf } from '../server/aiSettings.ts';
import { apiSpentTodayUsd, inputTokensAtMost, usdOf } from '../server/apiMoney.ts';
import { loadConfig, ROOT } from '../server/config.ts';
import { openDb, type Db } from '../server/db.ts';
import { createLlm, forRecordings } from '../server/llm.ts';
import { setCompanySetting } from '../server/companyScope.ts';

const SONNET = { input: 2, output: 10 }; // config/claude-models.json
const ANSWER = { answer: 'ได้ค่ะ', usedNotes: [], found: true };
const request = { purpose: 'brain-ask' as const, system: 'ตอบสั้น', prompt: 'ของแตกต้องทำยังไง', schema: {}, model: 'claude-sonnet-5-6', effort: 'low', recordKey: 'x', route: { brand: 'claude' as const, way: 'api' as const } };
const mostOneCall = usdOf(SONNET, inputTokensAtMost(request), 16000);

/** what the pretend server does next: answer, answer late, fail, or never answer */
let behave: 'ok' | 'slow' | 'fail' | 'hang' = 'ok';
let got = 0;
let server: http.Server;
let url = '';
let db: Db;

before(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      got += 1;
      if (behave === 'hang') return;
      if (behave === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":{"message":"overloaded"}}'); return; }
      const send = () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ model: 'claude-sonnet-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ANSWER) }], usage: { input_tokens: 1000, output_tokens: 100 } })); };
      if (behave === 'slow') setTimeout(send, 150); else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  process.env.ANTHROPIC_API_KEY = 'pretend-anthropic-key';
});
after(() => { server.closeAllConnections(); server.close(); delete process.env.ANTHROPIC_API_KEY; });
beforeEach(() => { db = openDb(':memory:'); got = 0; behave = 'ok'; });

const llmWithCap = (cap: number) => {
  setCompanySetting(db, 'apiDailyCapUsd', String(cap), null as unknown as number); // the first company's limit (no request: the first company)
  return forRecordings(createLlm(loadConfig({ llmMode: 'recorded', claudeApiBase: url, openaiApiBase: url, codexBin: path.join(ROOT, 'tests', 'fakes', 'codex.mjs') }), guardOf(db)), path.join(ROOT, 'samples', 'customer-reply', 'recorded'));
};

test('a model whose price is not known is not called through the API, and the reason is said', async () => {
  process.env.OPENAI_API_KEY = 'pretend-openai-key';
  try {
    const llm = llmWithCap(5);
    await assert.rejects(llm.ask({ ...request, model: 'gpt-test-big', route: { brand: 'codex', way: 'api' } }), /ไม่ทราบราคา/);
    assert.equal(got, 0, 'nothing went out');
    assert.equal(apiSpentTodayUsd(db), 0);
  } finally { delete process.env.OPENAI_API_KEY; }
});

test('the most a call could cost is held first; a call that would pass the limit does not go out', async () => {
  const llm = llmWithCap(mostOneCall * 0.9);
  await assert.rejects(llm.ask(request), /ไม่พอสำหรับครั้งนี้/);
  assert.equal(got, 0);
  assert.equal(apiSpentTodayUsd(db), 0);
});

test('after an answer the hold becomes the real cost', async () => {
  const llm = llmWithCap(1);
  await llm.ask(request);
  assert.equal(got, 1);
  assert.ok(Math.abs(apiSpentTodayUsd(db) - usdOf(SONNET, 1000, 100)) < 1e-12);
});

test('two questions at the same moment cannot both slip under the limit', async () => {
  behave = 'slow';
  const llm = llmWithCap(mostOneCall * 1.5); // room for one hold, not two
  const results = await Promise.allSettled([llm.ask(request), llm.ask(request)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(String((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason), /ไม่พอสำหรับครั้งนี้/);
  assert.equal(got, 1, 'only one request reached the API');
});

test('a call that fails counts the held amount, not 0', async () => {
  behave = 'fail';
  const llm = llmWithCap(1);
  await assert.rejects(llm.ask(request), /500/);
  assert.equal(got, 1);
  assert.ok(Math.abs(apiSpentTodayUsd(db) - mostOneCall) < 1e-12);
});

test('a call that runs out of time counts the held amount, not 0', async () => {
  behave = 'hang';
  const llm = llmWithCap(1);
  await assert.rejects(llm.ask({ ...request, timeoutMs: 200 }));
  assert.ok(Math.abs(apiSpentTodayUsd(db) - mostOneCall) < 1e-12);
});
