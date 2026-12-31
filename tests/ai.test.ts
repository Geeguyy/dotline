// Choosing the AI: brand, model, effort and way. Pretend programs stand in for the Claude and Codex CLIs,
// and pretend servers for the two APIs, so no real AI is called and no money is spent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { openaiApiProvider } from '../server/ai/openaiApi.ts';
import { loadConfig, ROOT } from '../server/config.ts';
import { askAi, startTestApp } from './helpers.ts';
import { apiSpentTodayUsd } from '../server/apiMoney.ts';
import { inCompany } from '../server/companyScope.ts';

const FAKES = path.join(ROOT, 'tests', 'fakes');
const ANSWER = { answer: 'ขอรูปสินค้าที่แตกภายใน 48 ชั่วโมงค่ะ', usedNotes: ['customer-reply/ของแตกระหว่างส่ง'], found: true };

/** a pretend API server that keeps every request it got and answers with what the test gives */
function pretendServer(reply: (body: any) => unknown) {
  const got: { url: string; headers: http.IncomingHttpHeaders; body: any }[] = [];
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => {
      const body = JSON.parse(text);
      got.push({ url: req.url ?? '', headers: req.headers, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply(body)));
    });
  });
  return new Promise<{ url: string; got: typeof got; close: () => void }>((resolve) => server.listen(0, '127.0.0.1', () =>
    resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, got, close: () => server.close() })));
}

let app: Awaited<ReturnType<typeof startTestApp>>;
let claudeApi: Awaited<ReturnType<typeof pretendServer>>;
let openaiApi: Awaited<ReturnType<typeof pretendServer>>;
let codexHome: string;
let claudeHome: string;

before(async () => {
  claudeApi = await pretendServer((body) => ({ model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ANSWER) }], usage: { input_tokens: 1000, output_tokens: 100 } }));
  openaiApi = await pretendServer((body) => ({ model: body.model, status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(ANSWER) }] }], usage: { input_tokens: 900, output_tokens: 90 } }));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-ai-test-'));
  codexHome = path.join(temp, 'codex');
  fs.mkdirSync(codexHome);
  fs.writeFileSync(path.join(codexHome, 'answer.json'), JSON.stringify(ANSWER));
  const tokenFile = path.join(temp, 'claude-token');
  fs.writeFileSync(tokenFile, 'pretend-token');
  app = await startTestApp({ codexBin: path.join(FAKES, 'codex.mjs'), codexHome, claudeBin: path.join(FAKES, 'claude.mjs'), realCallShare: 100, accountTrial: true, claudeTokenFile: tokenFile, claudeApiBase: claudeApi.url, openaiApiBase: openaiApi.url });
  claudeHome = path.join(app.temp, 'local', 'claude-home');
  fs.mkdirSync(claudeHome, { recursive: true });
  fs.writeFileSync(path.join(claudeHome, 'answer.json'), JSON.stringify(ANSWER));
});
after(async () => { await app.stop(); claudeApi.close(); openaiApi.close(); fs.rmSync(path.dirname(codexHome), { recursive: true, force: true }); });

const calls = (file: string): string[][] => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const execCalls = () => calls(path.join(codexHome, 'calls.jsonl')).filter((a) => a[0] === 'exec');
const claudeCalls = () => calls(path.join(claudeHome, 'calls.jsonl'));
const ask = (route: Parameters<typeof askAi>[1], model: string, effort: string) => askAi(app, route, model, effort);

test('the choices come from each brand: Codex models and efforts as its CLI lists them, Claude from the checked file', async () => {
  const admin = await app.login('admin');
  const { brands } = (await admin.get('/api/ai/options')).data;
  const codex = brands.find((b: any) => b.id === 'codex');
  const account = codex.ways.find((w: any) => w.id === 'account');
  assert.deepEqual(account.models.map((m: any) => m.id), ['gpt-test-big', 'gpt-test-small'], 'hidden models are left out');
  assert.deepEqual(account.models[1].efforts, ['low', 'medium']);
  const api = codex.ways.find((w: any) => w.id === 'api');
  assert.deepEqual(api.models.map((m: any) => m.id), ['gpt-test-big'], 'the API way offers only models marked supported_in_api');
  const claude = brands.find((b: any) => b.id === 'claude').ways.find((w: any) => w.id === 'account');
  assert.ok(claude.models.some((m: any) => m.id === 'claude-sonnet-5-6' && m.efforts.includes('xhigh')));
  assert.equal(claude.checkedAt, '2026-12-22');
  assert.equal((await (await app.login('staff')).get('/api/ai/options')).status, 403, 'a user never sees this');
});

test('the same question through the Codex account and the Claude account: each answer says who answered, and the effort sent changes with the choice', async () => {
  const codex = await ask({ brand: 'codex', way: 'account' }, 'gpt-test-big', 'high');
  assert.equal(codex.status, 200, JSON.stringify(codex.data));
  assert.equal(codex.data.brand, 'codex');
  assert.equal(codex.data.mode, 'codex-local');
  assert.equal(codex.data.effort, 'high');
  assert.deepEqual(codex.data.answer.usedNotes, ['customer-reply/ของแตกระหว่างส่ง']);
  const sent = execCalls().at(-1) as string[];
  assert.ok(sent.includes('model_reasoning_effort=high'));
  assert.ok(sent.includes('--ephemeral') && sent.includes('--ignore-user-config'));
  for (const feature of ['shell_tool', 'apps', 'plugins', 'browser_use', 'multi_agent']) assert.ok(sent.join(' ').includes(`--disable ${feature}`), feature);
  await ask({ brand: 'codex', way: 'account' }, 'gpt-test-big', 'low');
  assert.ok((execCalls().at(-1) as string[]).includes('model_reasoning_effort=low'), 'a new effort is what goes out');

  const claude = await ask({ brand: 'claude', way: 'account' }, 'claude-sonnet-5-6', 'xhigh');
  assert.equal(claude.status, 200, JSON.stringify(claude.data));
  assert.equal(claude.data.brand, 'claude');
  const args = claudeCalls().at(-1) as string[];
  assert.equal(args[args.indexOf('--effort') + 1], 'xhigh');
  assert.equal(args[args.indexOf('--model') + 1], 'claude-sonnet-5-6');
});

test('a way that cannot be used says why, and nothing else is tried in its place', async () => {
  fs.writeFileSync(path.join(codexHome, 'logged-out'), '');
  try {
    const before = { claude: claudeCalls().length, codex: execCalls().length, apis: claudeApi.got.length + openaiApi.got.length };
    // the login is trusted for a few minutes after a good check; a fresh app asks again
    const fresh = await startTestApp({ codexBin: path.join(FAKES, 'codex.mjs'), codexHome, claudeBin: path.join(FAKES, 'claude.mjs'), realCallShare: 100, accountTrial: true, claudeApiBase: claudeApi.url, openaiApiBase: openaiApi.url });
    try {
      const r = await askAi(fresh, { brand: 'codex', way: 'account' }, 'gpt-test-big', 'low');
      assert.equal(r.status, 503);
      assert.match(r.data.error, /Codex ยังไม่ได้เข้าสู่ระบบหรือหมดอายุ/);
      assert.match(r.data.error, /ไม่สลับไปทางอื่นให้เอง/);
    } finally { await fresh.stop(); }
    assert.deepEqual({ claude: claudeCalls().length, codex: execCalls().length, apis: claudeApi.got.length + openaiApi.got.length }, before);
  } finally { fs.rmSync(path.join(codexHome, 'logged-out')); }
});

test('a model the brand does not have, or an effort the model does not take, is refused before anything is sent', async () => {
  const before = execCalls().length;
  assert.match((await ask({ brand: 'codex', way: 'account' }, 'gpt-test-small', 'high')).data.error, /ไม่มี effort ระดับ high/);
  assert.match((await ask({ brand: 'codex', way: 'account' }, 'claude-sonnet-5-6', 'low')).data.error, /ไม่มี model/);
  assert.equal(execCalls().length, before);
});

test('an admin chooses which brands the company may use; a brand turned off is refused', async () => {
  const admin = await app.login('admin');
  assert.equal((await (await app.login('builder')).put('/api/ai/settings', { allowed: ['codex'] })).status, 403);
  assert.equal((await admin.put('/api/ai/settings', { allowed: ['claude'] })).status, 200);
  try {
    const r = await ask({ brand: 'codex', way: 'account' }, 'gpt-test-big', 'low');
    assert.equal(r.status, 503);
    assert.match(r.data.error, /ยังไม่เปิดให้ใช้ Codex/);
    assert.ok(!(await admin.get('/api/ai/options')).data.brands.some((b: any) => b.id === 'codex'));
  } finally { await admin.put('/api/ai/settings', { allowed: ['claude', 'codex'] }); }
});

test('the API ways: off while the daily limit is 0; then the request has the documented shape, the cost counts, an unpriced model and a call that might pass the limit are refused', async () => {
  const saved = { a: process.env.ANTHROPIC_API_KEY, o: process.env.OPENAI_API_KEY };
  process.env.ANTHROPIC_API_KEY = 'pretend-anthropic-key';
  process.env.OPENAI_API_KEY = 'pretend-openai-key';
  const admin = await app.login('admin');
  try {
    const off = await ask({ brand: 'claude', way: 'api' }, 'claude-sonnet-5-6', 'medium');
    assert.equal(off.status, 503);
    assert.match(off.data.error, /เพดานเงินต่อวันเป็น 0/);
    assert.equal(claudeApi.got.length, 0);

    await admin.put('/api/ai/settings', { apiDailyCapUsd: 1 });
    const claude = await ask({ brand: 'claude', way: 'api' }, 'claude-sonnet-5-6', 'medium');
    assert.equal(claude.status, 200, JSON.stringify(claude.data));
    const req = claudeApi.got.at(-1)!;
    assert.equal(req.url, '/v1/messages');
    assert.equal(req.headers['x-api-key'], 'pretend-anthropic-key');
    assert.equal(req.headers['anthropic-version'], '2026-10-21');
    assert.deepEqual(req.body.output_config.effort, 'medium');
    assert.equal(req.body.output_config.format.type, 'json_schema');
    assert.ok(Math.abs(inCompany('home', () => apiSpentTodayUsd(app.context.db)) - (1000 * 2 + 100 * 10) / 1e6) < 1e-9, 'Sonnet 5.6 price from the checked file');

    // OpenAI prices are not checked yet: through the door the model is refused, because its cost could not be counted
    const openai = await ask({ brand: 'codex', way: 'api' }, 'gpt-test-big', 'high');
    assert.equal(openai.status, 503);
    assert.match(openai.data.error, /ไม่ทราบราคา/);
    assert.equal(openaiApi.got.length, 0);
    // the request itself, sent straight from its file, has the documented shape
    const direct = await openaiApiProvider(loadConfig({ openaiApiBase: openaiApi.url })).ask({ purpose: 'brain-ask', system: 's', prompt: 'p', schema: {}, model: 'gpt-test-big', effort: 'high', recordKey: 'x' });
    const body = openaiApi.got.at(-1)!.body;
    assert.equal(openaiApi.got.at(-1)!.url, '/v1/responses');
    assert.equal(body.reasoning.effort, 'high');
    assert.equal(body.text.format.type, 'json_schema');
    assert.equal(body.text.format.strict, true);
    assert.equal(direct.tokensIn, 900);

    await admin.put('/api/ai/settings', { apiDailyCapUsd: 0.001 });
    const spent = await ask({ brand: 'claude', way: 'api' }, 'claude-sonnet-5-6', 'medium');
    assert.equal(spent.status, 503);
    assert.match(spent.data.error, /ครบเพดาน/);
    // with room left, but less than the most one call could cost, the call does not go out either
    const before = claudeApi.got.length;
    await admin.put('/api/ai/settings', { apiDailyCapUsd: 0.05 });
    const tooBig = await ask({ brand: 'claude', way: 'api' }, 'claude-sonnet-5-6', 'medium');
    assert.equal(tooBig.status, 503);
    assert.match(tooBig.data.error, /ไม่พอสำหรับครั้งนี้/);
    assert.equal(claudeApi.got.length, before);
  } finally {
    await admin.put('/api/ai/settings', { apiDailyCapUsd: 0 });
    if (saved.a) process.env.ANTHROPIC_API_KEY = saved.a; else delete process.env.ANTHROPIC_API_KEY;
    if (saved.o) process.env.OPENAI_API_KEY = saved.o; else delete process.env.OPENAI_API_KEY;
  }
});
