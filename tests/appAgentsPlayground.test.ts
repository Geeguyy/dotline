// The Playground of the app's owner: every agent of the app is tried by its own fields, two versions stand beside each other, what is asked back is answered there, and what was tried becomes a case that
// วัดผล asks. Nobody of a company reaches it, nothing of a company is in it, and a try is gone after 30 days.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { inboxDir } from '../server/appAgents/inbox.ts';
import { quietMeasure } from '../server/appAgents/measure.ts';
import { forgetTries, quietTries } from '../server/appAgents/playground.ts';
import { agentsHere } from '../server/appAgents/shelf.ts';
import { ROOT } from '../server/config.ts';
import type { AskRequest } from '../server/llm.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, 'it was not refused'); assert.match(r.data.error, words); };
const at = '/api/owner/agents-playground', page = async (agent: string, id = '') => ok(await owner.get(`${at}?agent=${agent}${id ? `&try=${id}` : ''}`)), example = async (agent: string, n = 0) => (await page(agent)).agent.examples[n].text;
const tried = async (body: object) => { const { id } = ok(await owner.post(at, body)); await quietTries(); return (await page((body as any).agent, id)).shown; };
/** a real AI that answers by a rule of the test; the account counts as open while it stands in */
async function withAi<T>(answer: (r: AskRequest) => Record<string, unknown>, work: (sent: AskRequest[]) => Promise<T>): Promise<T> {
  const real = app.context.llm, sent: AskRequest[] = [];
  app.context.llm = { ...real, status: async () => ({ ok: true }), ask: async (r) => { sent.push(r); return { answer: answer(r), tokensIn: 1000, tokensOut: 200, ms: 5, mode: 'claude-local', brand: 'claude', effort: r.effort, model: r.model, note: '', command: '', sent: { system: r.system, prompt: r.prompt } }; } };
  try { return await work(sent); } finally { app.context.llm = real; }
}
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); owner = await app.login('owner'); });
after(async () => { await quietTries(); await quietMeasure(); await app.stop(); });

test('every agent of the app is talked to by its own example, and the stand-in never judges', async () => {
  const first = await page('architect'); assert.deepEqual(first.agents.map((a: any) => a.id), agentsHere().map((a) => a.id));
  const ends: Record<string, string> = {};
  for (const { id } of first.agents) { const s = await tried({ agent: id, message: await example(id) }), t = s.versions[0].turns[0]; assert.equal(t.state, 'done', `${id}: ${t.told}`); assert.ok(t.sent.system && t.sent.prompt); ends[id] = t.shown.end; assert.doesNotMatch(JSON.stringify(t.shown.pieces), /undefined|\[object/); }
  assert.deepEqual(ends, { architect: 'draft', english: 'none', 'brain-ask': 'found', 'brain-quiz': 'asked', propose: 'proposed', group: 'grouped', judge: 'none', risk: 'none', 'tool-builder': 'none', 'tool-evaluator': 'none' });
  // where code decides before the AI in the app, it does so here, and says so
  const quiet = (await tried({ agent: 'brain-ask', message: await example('brain-ask', 2) })).versions[0].turns[0]; assert.deepEqual([quiet.calls, quiet.shown.end], [0, 'not-found']); assert.match(quiet.shown.pieces[0].why, /ไม่ได้ถาม AI/);
});

test('what is wrong with what was typed is said by the name of the field; the real AI is off until whoever opened the app says how often', async () => {
  const say = (given: object, message = 'คืนได้ใน 14 วัน', more = {}) => owner.post(at, { agent: 'judge', given, message, ...more });
  no(await say({}, '  '), /พิมพ์ข้อความก่อน/); no(await say({ rule: ' ' }), /ใส่ "กฎที่ใช้ตรวจ" ก่อน/); no(await say({ where: 'x' }), /เลือก "ตรวจที่ไหน"/); no(await say({ notes: 'ไม่มีหัว' }), /ขึ้นต้นด้วย #/); no(await owner.post(at, { agent: 'nobody', message: 'x' }), /ยังลองที่นี่ไม่ได้/); no(await say({}, 'x', { versions: [9] }), /ไม่มี agent/);
  const { account, tries } = await page('judge'); assert.equal(account.ok, false); no(await owner.post(at, { agent: 'judge', message: 'x', way: 'account' }), /ใช้ AI จริงไม่ได้ตอนนี้/); no(await owner.post(at, { agent: 'judge', message: 'x', way: 'claude-api' }), /เลือกก่อนว่าให้ใครตอบ/); assert.equal((await page('judge')).tries.length, tries.length);
});

test('Architect 1 and a version only taken in, beside each other: 2 asks back, is answered, and the try becomes a case that วัดผล asks', async () => {
  const folder = path.join(inboxDir(app.context), 'architect-2'); fs.cpSync(path.join(ROOT, 'docs/agent-package/architect-2'), folder, { recursive: true });
  ok(await owner.post('/api/owner/agents-inbox/architect-2', { seen: ok(await owner.get('/api/owner/agents-inbox')).packs[0].print }));
  const draft = { result: 'draft', questions: [], cannot: [], left: [], name: 'ตอบรีวิว', summary: 'สรุป', notes: [], fields: [{ name: 'รีวิว', kind: 'long', must: true, help: '', options: [] }], cases: [], steps: [{ name: 'ร่าง', kind: 'ai', orders: 'Answer.', thai: 'ตอบ', rules: [], asks: [], sorts: [], fails: 'stop', answer: '' }, { name: 'ส่งไลน์', kind: 'line', orders: '' }] };
  const second = (r: AskRequest) => /At most two short/.test(r.system);
  await withAi((r) => (r.purpose === 'architect-change' ? { result: 'change', say: 'ให้หัวหน้าร้านอ่าน', questions: [], cannot: [], ops: [], wanted: [] } : second(r) && !r.prompt.includes('<asked>') ? { ...draft, result: 'ask', questions: ['ใครอ่านก่อนใช้'] } : draft), async (sent) => {
    const { id } = ok(await owner.post(at, { agent: 'architect', versions: [2, 1], message: 'ตอบรีวิวให้ที', given: { notes: 'การคืนสินค้า' }, way: 'account' })); await quietTries();
    const [one, two] = (await page('architect', id)).shown.versions.map((v: any) => v.turns.at(-1)); assert.deepEqual([one.end, two.end, one.calls, one.tokens, two.shown.asks], ['ได้ร่าง', 'ถามกลับ', 1, 1200, ['ใครอ่านก่อนใช้']]); assert.ok(one.usd > 0 && one.model);
    assert.match(one.shown.dropped.join(), /ส่งไลน์/); assert.deepEqual(sent.map((r) => [r.agent!.version, r.route!.way, r.model, r.effort, r.timeoutMs]).sort(), [[1, 'account', 'claude-sonnet-5-6', 'medium', 180_000], [2, 'account', 'claude-sonnet-5-6', 'high', 240_000]]);
    // one message goes to both: for 2 it answers what was asked, for 1 it changes the draft it gave
    no(await owner.post(`${at}/${id}/say`, { message: ' ' }), /พิมพ์ข้อความก่อน/); ok(await owner.post(`${at}/${id}/say`, { message: 'หัวหน้าร้าน' })); await quietTries(); const [of1, of2] = [1, 2].map((v) => sent.findLast((r) => r.agent!.version === v)!.prompt);
    assert.match(of2, /<asked>\nใครอ่านก่อนใช้\n→ หัวหน้าร้าน/); assert.doesNotMatch(of2, /<findings>/); assert.match(of1, /^<draft>[\s\S]*<said>\nหัวหน้าร้าน\n<\/said>/, 'a change of the draft is the one question of a change, as on the pages of a project'); assert.equal(sent.findLast((r) => r.agent!.version === 1)!.purpose, 'architect-change');
    const after = (await page('architect', id)).shown.versions; assert.deepEqual(after.map((v: any) => v.turns.map((t: any) => [t.message, t.end])), [[['ตอบรีวิวให้ที', 'ได้ร่าง'], ['หัวหน้าร้าน', 'ได้ร่าง']], [['ตอบรีวิวให้ที', 'ถามกลับ'], ['หัวหน้าร้าน', 'ได้ร่าง']]]);
    // kept, and found again where the versions are measured
    no(await owner.post(`${at}/${id}/keep`, { version: 2, name: '', end: 'draft' }), /ตั้งชื่อ/); no(await owner.post(`${at}/${id}/keep`, { version: 2, name: 'x', end: 'nothing' }), /จบแบบไหน/);
    ok(await owner.post(`${at}/${id}/keep`, { version: 2, name: 'รีวิวสั้น', end: 'draft', must: 'ตอบรีวิว', never: ['คืนเงินแน่นอน'] })); ok(await owner.post(`${at}/${id}/keep`, { version: 1, turn: 1, name: 'ต้องมีคนอ่าน', end: 'draft', must: 'หัวหน้าอ่าน' })); no(await owner.post(`${at}/${id}/keep`, { version: 1, name: 'รีวิวสั้น', end: 'draft' }), /มีข้อสอบชื่อนี้แล้ว/);
  });
  const read = async () => ok(await owner.get('/api/owner/agents-measure?agent=architect')), kept = (await read()).cases.filter((c: any) => c.mine); assert.deepEqual(kept.map((c: any) => c.name), ['รีวิวสั้น', 'ต้องมีคนอ่าน']); assert.match(kept[0].asks, /หัวหน้าร้าน/); assert.match(kept[0].wants, /ต้องได้ร่าง · มีคำว่า ตอบรีวิว · ไม่มีคำว่า คืนเงินแน่นอน/);
  await withAi(() => draft, async (sent) => { const real = app.context.llm.made; (app.context.llm as any).made = { brand: 'claude', way: 'account' }; ok(await owner.post('/api/owner/agents-measure', { agent: 'architect', versions: [1, 2] })); await quietMeasure(); (app.context.llm as any).made = real; assert.ok(sent.some((r) => r.prompt.includes('→ หัวหน้าร้าน')) && !sent.some((r) => r.prompt.includes('<findings>')), 'a case is asked as it stood when it was kept'); });
  const cells = (name: string, m: any) => m.cases.find((c: any) => c.name === name).cells.map((x: any) => x.verdict), m = await read(); assert.deepEqual([cells('รีวิวสั้น', m), cells('ต้องมีคนอ่าน', m)], [['right', 'right'], ['wrong', 'wrong']]);
  ok(await owner.post(`/api/owner/agents-cases/${kept[1].id}/drop`)); no(await owner.post(`/api/owner/agents-cases/${kept[1].id}/drop`), /ไม่พบ/); assert.equal((await read()).cases.filter((c: any) => c.mine).length, 1);
});

test('an agent with no exam of its own gets one from the Playground; a judge is asked in the words of each place it works in', async () => {
  assert.ok(ok(await owner.get('/api/owner/agents-measure')).without.includes('ถาม Brain'));
  const { id } = ok(await owner.post(at, { agent: 'brain-ask', message: await example('brain-ask') })); await quietTries(); ok(await owner.post(`${at}/${id}/keep`, { version: 1, name: 'ของลดราคา', end: 'found', must: 'ไซซ์' }));
  ok(await owner.post('/api/owner/agents-measure', { agent: 'brain-ask' })); await quietMeasure(); const m = ok(await owner.get('/api/owner/agents-measure?agent=brain-ask')); assert.deepEqual([m.agent, m.score[0].right, m.score[0].of], ['brain-ask', 1, 1]);
  const systems = await withAi(() => ({ result: 'flagged', reason: 'บอก 14 วัน' }), async (sent) => { for (const where of ['step', 'reply', 'compare']) { const t = (await tried({ agent: 'judge', given: { where }, message: 'คืนได้ใน 14 วัน', way: 'account' })).versions[0].turns[0]; assert.deepEqual([t.end, t.shown.pieces[0]], ['ไม่ให้ผ่าน', { kind: 'says', ok: false, words: 'ไม่ผ่าน', why: 'บอก 14 วัน' }]); } return sent.map((r) => r.system); });
  assert.equal(new Set(systems).size, 3);
  const grade = await withAi((r) => (r.purpose === 'brain-quiz' ? { question: 'คืนได้กี่วัน', keyPoints: ['7 วัน'], usedNotes: ['playground/การคืนสินค้า'] } : { verdict: 'partly', right: ['7 วัน'], missing: ['ยังไม่ใช้'], wrong: [], usedNotes: ['playground/ไม่มีจริง'] }), async (sent) => { const s = await tried({ agent: 'brain-quiz', message: 'ถามมาเลย', way: 'account' }); assert.deepEqual([s.versions[0].turns[0].shown.asks, s.versions[0].turns[0].shown.pieces], [['คืนได้กี่วัน'], []], 'what a good answer has is not shown to whoever practises'); ok(await owner.post(`${at}/${s.id}/say`, { message: '7 วัน' })); await quietTries(); assert.match(sent.at(-1)!.prompt, /<key_points>\n7 วัน/); return (await page('brain-quiz', s.id)).shown.versions[0].turns[1]; });
  assert.equal(grade.end, 'บอกว่าถูกบางส่วน'); assert.match(grade.shown.dropped[0], /ไม่มีจริง/);
});

test('an answer nobody can use is shown for what it is, and a call that failed is counted', async () => {
  const t = await withAi(() => ({ result: 'draft', steps: [], fields: [] }), async () => (await tried({ agent: 'architect', message: 'ตอบรีวิว', way: 'account' })).versions[0].turns[0]); assert.equal(t.state, 'failed'); assert.match(t.told, /ตอบไม่ครบ/); assert.deepEqual(t.form, { result: 'draft', steps: [], fields: [] }); assert.equal(t.calls, 1);
});

test('Brain is asked on: what was said before goes with the next question, as in the app, and a failed answer leaves the talk where it stood', async () => {
  const s = await withAi((r) => { if (r.prompt.includes('ล่ม')) throw new Error('ล่ม'); return { answer: 'ภายใน 7 วัน', usedNotes: ['playground/การคืนสินค้า'], found: true }; }, async (sent) => {
    const { id } = await tried({ agent: 'brain-ask', message: 'คืนสินค้าได้กี่วัน', way: 'account' }); for (const message of ['การคืนสินค้า ล่ม', 'แล้วของลดราคาล่ะ']) { ok(await owner.post(`${at}/${id}/say`, { message })); await quietTries(); }
    assert.match(sent.at(-1)!.prompt, /<history>\nถาม: คืนสินค้าได้กี่วัน\nตอบ: [\s\S]*7 วัน[\s\S]*<\/history>/); assert.doesNotMatch(sent.at(-1)!.prompt, /ล่ม/); return (await page('brain-ask', id)).shown; });
  assert.deepEqual(s.versions[0].turns.map((t: any) => t.state), ['done', 'failed', 'done']);
});

test('nobody of a company reaches it, no company is charged for it, and it is gone after 30 days while its case stays', async () => {
  const id = (await page('architect')).tries[0].id;
  for (const name of ['admin', 'builder', 'builder2', 'staff', 'clinic-admin']) { const who = await app.login(name); assert.equal((await who.get(at)).status, 403); for (const [to, body] of [[at, { agent: 'risk', message: 'x' }], [`${at}/${id}/say`, {}], [`${at}/${id}/keep`, {}], ['/api/owner/agents-cases/K-1/drop', {}]] as const) assert.equal((await who.post(to, body)).status, 403); }
  const { db } = app.context, n = (sql: string) => (db.prepare(sql).get() as { n: number }).n; assert.equal(n('SELECT COUNT(*) AS n FROM app_agent_calls WHERE company_id IS NOT NULL'), 0); assert.ok(n('SELECT COUNT(*) AS n FROM app_agent_calls') > 8);
  const all = n('SELECT COUNT(*) AS n FROM app_agent_tries'); forgetTries(db); assert.equal(n('SELECT COUNT(*) AS n FROM app_agent_tries'), all);
  db.prepare('UPDATE app_agent_tries SET at = ?').run(new Date(Date.now() - 31 * 86_400_000).toISOString()); assert.deepEqual((await page('architect')).tries, []); no(await owner.get(`${at}?agent=architect&try=${id}`), /ไม่พบการลองนี้/); assert.equal(n('SELECT COUNT(*) AS n FROM app_agent_try_turns'), 0); assert.equal((await page('architect')).cases, 1);
});
