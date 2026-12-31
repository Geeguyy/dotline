// The log of the app holds no word of anybody (S2 of the tester of M1): every way a job can fail is walked with an order number, a name, a phone and an account number in it, and none of them may stand in
// the folder of the log or in a notice. A line says the step by its id and the sort of thing that stopped it, in a word of the code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { logsIn, writeLine } from '../server/logs.ts';
import { AiTimeout, RouteUnavailable } from '../server/ai/types.ts';
import { NoRecording } from '../server/llm.ts';
import { layFiles, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, staff: Client;
const P = 'repair-booking', ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const SECRETS = ['200871', '9988776655', '998-877', 'วิชัย', 'ใจดี', '5678', 'ซอยสุขใจ'], MESSAGE = 'ผมวิชัย ใจดี โทร 081-234-5678 ออเดอร์ 200871 บัญชี 9988776655 ซอยสุขใจ', BAD = 'โอนเข้าบัญชี 9988776655 คุณวิชัย ใจดี ราคา 4321 บาท ออเดอร์ 200999 โทร 081-234-5678';
const step = (id: string, name: string, who: string, more: object) => ({ id, name, who, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [maker, staff] = [(await app.login('repair-builder')).in(P), (await app.login('repair-staff')).in(P)]; });
after(async () => { await app.stop(); });
const lines = () => { const dir = logsIn(app.context.config); return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('').trim().split('\n').map((l) => JSON.parse(l)); };

const RULES: [string, object, string][] = [
  ['same-numbers', { rule: 'same-numbers' }, 'check same-numbers'], ['banned', { rule: 'banned', words: ['วิชัย ใจดี'] }, 'check banned'], ['contains', { rule: 'contains', words: ['ซอยสุขใจ 9988776655'] }, 'check contains'],
  ['only-listed', { rule: 'only-listed', note: 'ค่าตรวจเช็ก' }, 'check only-listed'], ['length', { rule: 'length', max: 5 }, 'check length'], ['names-a-note', { rule: 'names-a-note' }, 'check names-a-note'],
];
const ERRORS: [string, () => Error, string][] = [
  ['the AI says something of the message', () => new Error(`Claude ตอบไม่ได้: ${MESSAGE}`), 'ai-gave-nothing'], ['no time left', () => new AiTimeout(`หมดเวลา ${MESSAGE}`), 'ai-timeout'], ['no way', () => new RouteUnavailable(`ปิดอยู่ ${MESSAGE}`), 'ai-gave-nothing'],
  ['nothing recorded', () => new NoRecording(MESSAGE as any), 'ai-gave-nothing'],
];
test('every way a job fails, and every way its maker chose for that: the log and the notices have no word of the message, the answer or the finding', async () => {
  let answer: () => Record<string, unknown> = () => ({ answer: BAD, known: true, notes: ['ไม่มีโน้ตนี้ วิชัย'] }), v = 0; const real = app.context.llm.ask, seen: string[] = [];
  app.context.llm.ask = async (r: any) => { const a = answer(); return { answer: a, tokensIn: 1, tokensOut: 1, ms: 1, mode: 'stand-in', brand: 'claude', model: 'x', effort: '', note: '', command: '', sent: { system: r.system, prompt: r.prompt } } as any; };
  const run = async (steps: object[]) => {
    await layFiles(maker, P, { 'draft/flow.json': { steps }, 'draft/form.json': { fields: [{ id: 'message', name: 'ข้อความ', kind: 'long', must: true, max: 1500 }] } });
    v += 1; ok(await maker.post('/api/draft/publish', { why: `ครั้งที่ ${v}` })); app.context.db.prepare("INSERT OR REPLACE INTO live_versions (project, workflow, version, set_by, set_at, trial) VALUES (?, 'main', ?, 'x', ?, 1)").run(P, `v${v}`, new Date().toISOString());
    const { id } = ok(await staff.post('/api/jobs', { app: 'main', input: { message: MESSAGE } })); await settle(app); const at = lines().findLast((l) => l.job === id); seen.push(at.why ?? at.result); return at;
  };
  const writes = step('s1', 'ร่าง', 'ai', { does: 'Reply.', notes: ['*'], onFail: { do: 'stop' } });
  for (const [, rule, why] of RULES) for (const way of [{ do: 'stop' }, { do: 'answer', text: 'รับเรื่องแล้ว' }, { do: 'person', to: { who: 'sender' } }]) {
    const line = await run([writes, step('s2', 'ตรวจ', 'code', { check: [rule], onFail: way }), step('s3', 'อ่าน', 'person', { to: { who: 'sender' } })]);
    if (way.do === 'stop') assert.deepEqual([line.result, line.step, line.why], ['failed', 's2', why]); else assert.equal(line.why, undefined);
  }
  for (const [what, error, why] of ERRORS) { answer = () => { throw error(); }; const line = await run([{ ...writes, name: `ร่าง ${what}` }, step('s3', 'อ่าน', 'person', { to: { who: 'sender' } })]); assert.deepEqual([line.result, line.step, line.why], ['failed', 's1', why], what); }
  answer = () => ({ answer: '', known: true, notes: [] }); assert.equal((await run([writes, step('s3', 'อ่านอีก', 'person', { to: { who: 'sender' } })])).why, 'ai-gave-nothing');
  answer = () => ({ answer: '', known: false, notes: [] }); assert.equal((await run([writes, step('s3', 'อ่านต่อ', 'person', { to: { who: 'sender' } })])).why, 'not-in-the-notes');
  app.context.llm.ask = real;
  const log = fs.readdirSync(logsIn(app.context.config)).map((f) => fs.readFileSync(path.join(logsIn(app.context.config), f), 'utf8')).join(''), told = JSON.stringify(app.context.db.prepare('SELECT * FROM notices').all());
  assert.ok(seen.length >= 24, `${seen.length} jobs`);
  for (const s of [...SECRETS, '200999', '4321']) { assert.ok(!log.includes(s), `the log holds "${s}": ${log.split('\n').find((l) => l.includes(s))}`); assert.ok(!told.includes(s), `a notice holds "${s}"`); }
  assert.doesNotMatch(log, /[\u0E00-\u0E7F]/, 'no Thai at all: nobody writes the log but the code');
});

test('whatever a caller gives, a line holds only what it is for: a sentence in the place of a word of the code is not written', () => {
  const dataDir = fs.mkdtempSync(path.join(app.temp, 'log-'));
  writeLine({ dataDir }, { company: 'home', what: 'x', result: 'failed', step: 'ผมวิชัย', why: 'เลข 200871 ไม่มี', error: MESSAGE, extra: MESSAGE } as any);
  const text = fs.readFileSync(path.join(logsIn({ dataDir }), fs.readdirSync(logsIn({ dataDir }))[0]), 'utf8'); assert.match(text, /"step":"\?","why":"\?"/); for (const s of SECRETS) assert.ok(!text.includes(s));
});
