// The seat belt of the accounts on this machine, one count for each provider: no call without a share, every call counted before it goes out, none after the last, and none made again by itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { claudeAccountProvider } from '../server/ai/claudeAccount.ts';
import { codexAccount } from '../server/ai/codexAccount.ts';
import { realCallsMade, shareLeft } from '../server/ai/realCalls.ts';
import { ROOT, loadConfig } from '../server/config.ts';
import { createLlm } from '../server/llm.ts';
import { triesOf } from '../server/queue.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => {
  app = await startTestApp();
  const home = path.join(app.temp, 'local', 'claude-home'); // where the pretend program reads what to answer
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'answer.json'), JSON.stringify({ risk: 'normal', reason: 'ทั่วไป' }));
});
after(async () => { await app.stop(); });
const REQUEST = { purpose: 'risk', system: 's', prompt: 'p', schema: {}, model: 'claude-sonnet-5-5', effort: 'low', recordKey: 'k', route: { brand: 'claude', way: 'account' } } as const;
const door = (share: number | null, dir = 'share', bin = path.join(ROOT, 'tests', 'fakes', 'claude.mjs')) => { const tokenFile = path.join(app.temp, 'token.txt'); fs.writeFileSync(tokenFile, 'pretend'); const config = { ...app.context.config, dataDir: path.join(app.temp, dir), claudeBin: bin, claudeTokenFile: tokenFile, realCallShare: share }; return { config, llm: createLlm(config) }; };

test('without a share nothing is asked, and the words say what is missing', async () => {
  const { config, llm } = door(null, 'none');
  await assert.rejects(llm.ask(REQUEST), /DOTLINE_REAL_CALL_SHARE/);
  assert.equal(realCallsMade(config, 'claude'), 0);
});
test('two of two: the third is refused, also by an app that was started again; one that fails counts', async () => {
  await door(2).llm.ask(REQUEST);
  await assert.rejects(door(2, 'share', '/usr/bin/false').llm.ask(REQUEST), /Claude/);
  const { config, llm } = door(2);
  assert.equal(realCallsMade(config, 'claude'), 2);
  await assert.rejects(llm.ask(REQUEST), /ครบ 2 ครั้ง/);
  assert.equal(realCallsMade(config, 'claude'), 2);
  fs.writeFileSync(path.join(config.dataDir, 'real-calls.json'), '{ broken');
  await assert.rejects(door(9).llm.ask(REQUEST), /ไม่ออก/, 'a count nobody can read is not none');
});
test('two at once cannot both be the last one', async () => {
  const { config, llm } = door(1, 'once'), all = await Promise.allSettled([llm.ask(REQUEST), llm.ask(REQUEST), llm.ask(REQUEST)]);
  assert.deepEqual([all.filter((r) => r.status === 'fulfilled').length, realCallsMade(config, 'claude')], [1, 1]);
});
test('a job on it is tried once, any other way as before', () => {
  const llm = { ...app.context.llm, mode: 'claude-local' as const };
  assert.deepEqual([triesOf({ config: { ...app.context.config, realCallShare: 5 }, llm }), triesOf({ config: { ...app.context.config, realCallShare: 5 }, llm: app.context.llm }), triesOf({ config: { ...app.context.config, realCallShare: null }, llm })], [1, 3, 3]);
});

// ---------- one count for each provider: both programs are pretend ones, Codex signed in to a temporary folder ----------
const two = (dir: string, shares: Record<string, unknown>) => {
  const { config } = door(null, dir), home = path.join(app.temp, `${dir}-codex`); fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'answer.json'), '{"risk":"normal"}');
  const all = { ...config, codexBin: path.join(ROOT, 'tests', 'fakes', 'codex.mjs'), codexHome: null, ...shares }, sign = { key: 'k', status: async () => ({ ok: true }), env: () => ({ PATH: process.env.PATH, HOME: home, CODEX_HOME: home }) };
  const claude = claudeAccountProvider(all), codex = codexAccount(all, () => sign as any).provider, file = path.join(config.dataDir, 'real-calls.json');
  const went = () => { try { return fs.readFileSync(path.join(home, 'calls.jsonl'), 'utf8').split('\n').filter((l) => l.startsWith('["exec"')).length; } catch { return 0; } };
  return { all, file, went, claude: () => claude.ask(REQUEST as any), codex: () => codex.ask({ ...REQUEST, model: 'gpt-test-big' } as any), made: () => [realCallsMade(all, 'claude'), realCallsMade(all, 'codex')] };
};
test('a used up Claude leaves Codex open, and the other way round; each says its own name', async () => {
  const a = two('claude-out', { realCallShare: null, realCallShares: { claude: 1, codex: 2 } });
  await a.claude(); await assert.rejects(a.claude(), /Claude.*ครบ 1 ครั้ง/); assert.equal(shareLeft(a.all, 'codex').ok, true); await a.codex(); assert.deepEqual(a.made(), [1, 1]);
  const b = two('codex-out', { realCallShare: null, realCallShares: { claude: 2, codex: 1 } });
  await b.codex(); await assert.rejects(b.codex(), /Codex.*ครบ 1 ครั้ง/); await b.claude(); assert.deepEqual([b.made(), b.went()], [[1, 1], 1]);
});
test('one number given at the start is the number of each; a number of its own goes before it; none is none', async () => {
  const a = two('one-number', { realCallShare: 1, realCallShares: {} }); await a.claude(); await a.codex(); await assert.rejects(a.claude(), /ครบ 1/); await assert.rejects(a.codex(), /ครบ 1/); assert.deepEqual(a.made(), [1, 1]);
  const b = two('own-number', { realCallShare: 5, realCallShares: { codex: 0 } }); await b.claude(); await assert.rejects(b.codex(), /ครบ 0/); assert.equal(b.went(), 0);
  const c = two('only-claude', { realCallShare: null, realCallShares: { claude: 1 } }); await assert.rejects(c.codex(), /DOTLINE_REAL_CALL_SHARE_CODEX/); await c.claude(); assert.deepEqual([c.made(), c.went()], [[1, 0], 0]);
});
test('two at once at the last one of Codex: one goes out', async () => {
  const x = two('codex-once', { realCallShare: null, realCallShares: { codex: 1 } }), all = await Promise.allSettled([x.codex(), x.codex()]);
  assert.deepEqual([all.filter((r) => r.status === 'fulfilled').length, x.made(), x.went()], [1, [0, 1], 1]);
});
test('an old count without names is counted against both, and stays so when named calls are added', async () => {
  const x = two('old-count', { realCallShare: 3, realCallShares: {} }); fs.mkdirSync(path.dirname(x.file), { recursive: true });
  fs.writeFileSync(x.file, JSON.stringify({ share: 3, calls: ['2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z'] })); assert.deepEqual(x.made(), [2, 2]);
  await x.codex(); assert.deepEqual(x.made(), [2, 3]); await assert.rejects(x.codex(), /ครบ 3/); await x.claude(); assert.deepEqual(x.made(), [3, 3]);
  fs.writeFileSync(x.file, JSON.stringify({ calls: [{ at: 'x', by: 'somebody' }, null, 7] })); assert.deepEqual(x.made(), [3, 3], 'a call nobody can place is a call of both');
});
test('a restart begins no count again, and a count that cannot be read lets neither out', async () => {
  const x = two('again', { realCallShare: 1, realCallShares: {} }); await x.codex(); const y = two('again', { realCallShare: 1, realCallShares: {} }); assert.deepEqual(y.made(), [0, 1]); await assert.rejects(y.codex(), /ครบ 1/); await y.claude();
  for (const bad of ['{ broken', '{}', 'null', '{"calls":3}']) { fs.writeFileSync(x.file, bad); const z = two('again', { realCallShare: 9, realCallShares: {} }); await assert.rejects(z.claude(), /ไม่ออก/); await assert.rejects(z.codex(), /ไม่ออก/); assert.deepEqual([z.made(), fs.readFileSync(x.file, 'utf8')], [[null, null], bad]); }
  assert.equal(x.went(), 1);
});
test('the numbers come from whoever starts the app; a number that cannot be read is none, not the other one', () => {
  const NAMES = ['', '_CLAUDE', '_CODEX'].map((x) => `DOTLINE_REAL_CALL_SHARE${x}`), was = NAMES.map((n) => process.env[n]);
  const given = (...v: (string | undefined)[]) => { NAMES.forEach((n, i) => { if (v[i] === undefined) delete process.env[n]; else process.env[n] = v[i]; }); const c = { ...loadConfig(), dataDir: path.join(app.temp, 'nothing') }; return (['claude', 'codex'] as const).map((b) => { const l = shareLeft(c, b); return l.ok ? l.left : null; }); };
  try { assert.deepEqual([given(), given('200'), given('200', '3'), given(undefined, '3', '4'), given('200', undefined, 'many')], [[null, null], [200, 200], [3, 200], [3, 4], [200, null]]); } finally { NAMES.forEach((n, i) => { if (was[i] === undefined) delete process.env[n]; else process.env[n] = was[i]; }); }
});
test('a job on an account is tried once only when that provider was given calls', () => {
  const llm = { ...app.context.llm, mode: 'recorded' as const, made: { brand: 'codex', way: 'account' } as const }, of = (realCallShares: object) => triesOf({ config: { ...app.context.config, realCallShare: null, realCallShares }, llm });
  assert.deepEqual([of({ codex: 5 }), of({ claude: 5 })], [1, 3]);
});
