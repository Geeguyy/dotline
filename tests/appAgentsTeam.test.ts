// A team of the app's own agents: subagents stand in slots of the set, through the draft like every other change; a talk with the whole team says who did what; a subagent is talked to alone on the work of its slot.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { inboxDir } from '../server/appAgents/inbox.ts';
import { quietTries } from '../server/appAgents/playground.ts';
import { hideOrders } from '../server/appAgents/shelf.ts';
import { ROOT } from '../server/config.ts';
import type { AskRequest } from '../server/llm.ts';
import { laySubs } from './fakes/subagents.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, 'it was not refused'); assert.match(r.data.error, words); };
const at = '/api/owner/agents-playground', seat = (slot: string, agent: string | null, version = 1) => owner.put('/api/owner/agents-draft', { slot, agent, version }), CLEAR = 'พนักงานวางรีวิวของลูกค้า ให้ร่างคำตอบไม่เกิน 400 ตัวอักษร หัวหน้าร้านอ่านก่อนใช้';
async function talk(agent: string, ...messages: string[]) { const { id } = ok(await owner.post(at, { agent, message: messages[0] })); await quietTries(); for (const message of messages.slice(1)) { ok(await owner.post(`${at}/${id}/say`, { message })); await quietTries(); } return ok(await owner.get(`${at}?agent=${agent}&try=${id}`)).shown.versions[0].turns; }
async function asked<T>(work: () => Promise<T>, answer: (r: AskRequest) => Record<string, unknown> | undefined = () => undefined): Promise<[T, AskRequest[]]> { const real = app.context.llm, sent: AskRequest[] = []; app.context.llm = { ...real, ask: async (r) => { sent.push(r); const mine = answer(r), got = await real.ask(r); return mine ? { ...got, answer: mine } : got; } }; try { return [await work(), sent]; } finally { app.context.llm = real; } }
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); owner = await app.login('owner'); });
after(async () => { await quietTries(); await app.stop(); });

test('with no helper the team is the Architect alone: one question, the same as his, and the page says so', async () => {
  const p = ok(await owner.get(at)); assert.deepEqual([p.agent.id, p.agent.team, p.agent.helpers, p.agent.calls, p.teams.map((t: any) => [t.id, t.more])], ['team-architect', true, 0, 1, [['team-architect', 'ทำคนเดียว'], [null, 'ยังไม่มา']]]);
  const [[turn], sent] = await asked(() => talk('team-architect', CLEAR)); assert.equal(sent.length, 1); assert.equal(turn.end, 'ได้ร่าง'); assert.deepEqual(turn.parts, []); assert.deepEqual(sent[0].agent, { id: 'architect', version: 1 });
});

test('a subagent stands only in a slot it fits, through the draft, and one press puts the team in use', async () => {
  laySubs(app.context.db, (app.context.db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as { id: number }).id);
  no(await seat('layout', 'lead'), /Lead ทำช่อง "วางผัง" ไม่ได้/); no(await seat('tool', 'lead'), /ไม่รันโค้ด/); no(await seat('nothing', 'lead'), /ไม่มีช่องนี้/); no(await seat('ask', 'nobody'), /ไม่มี agent/); no(await seat('ask', 'lead', 7), /ไม่มี agent/);
  ok(await seat('ask', 'lead')); ok(await seat('check', 'reviewer')); const map = ok(await seat('layout', 'node-designer')); assert.deepEqual(map.draft.changes.map((c: any) => [c.slot, c.words, c.untried]).sort(), [['ask', 'คุยและถามกลับ: Architect ทำเอง → Lead รุ่น 1', true], ['check', 'ตรวจร่าง: Architect ทำเอง → Reviewer รุ่น 1', true], ['layout', 'วางผัง: Architect ทำเอง → Node Designer รุ่น 1', true]]);
  const p = ok(await owner.get(at)); assert.deepEqual([p.agent.name, p.agent.helpers, p.agent.calls], ['Architect + 3 ผู้ช่วย', 3, 8]); assert.deepEqual(p.agents.slice(-3).map((a: any) => [a.name, a.idle]), [['Lead', false], ['Node Designer', false], ['Reviewer', false]]);
});

test('a talk with the team: each part says who did it, a question back ends it, an answer goes on, a change is made by the main one', async () => {
  const [turns, sent] = await asked(() => talk('team-architect', 'ทำรายงานให้ที', CLEAR, 'ขอให้สั้นลง'));
  assert.deepEqual(turns[0].parts.map((p: any) => [p.by, p.id, p.asks.length]), [['Lead', 'ask', 2]]); assert.equal(turns[0].end, 'ถามกลับ'); assert.equal(turns[0].shown.asks.length, 2);
  assert.deepEqual(turns[1].parts.map((p: any) => [p.by, p.id, p.state]), [['Lead', 'ask', 'done'], ['Node Designer', 'layout', 'done'], ['Architect', 'main', 'done'], ['Reviewer', 'check', 'done']]); assert.equal(turns[1].end, 'ได้ร่าง'); assert.match(JSON.stringify(turns[1].parts[1].pieces), /ขั้นที่วางไว้/); assert.ok(turns[1].parts.every((p: any) => p.sent.prompt && p.form));
  assert.deepEqual(turns[2].parts.map((p: any) => p.id), ['main'], 'a change goes to the main one alone, not through the questions again'); assert.equal(sent.at(-1)!.purpose, 'architect-change'); assert.match(sent.at(-1)!.prompt, /<said>\nขอให้สั้นลง/); assert.ok(sent.slice(0, -1).every((r) => r.agent!.team === 1), 'the draft was made by the team'); assert.equal(sent.at(-1)!.agent!.id, 'architect');
  // one that breaks: its part is done by the main one, and the talk says so
  const [[broken]] = await asked(() => talk('team-architect', CLEAR), (r) => (r.agent?.id === 'node-designer' ? { steps: 'x' } : undefined)), part = broken.parts.find((x: any) => x.id === 'layout'); assert.deepEqual([part.state, part.by, part.calls, broken.end], ['alone', 'Node Designer', 2, 'ได้ร่าง']); assert.match(part.why, /ผิดสองครั้ง/);
});

test('one subagent alone does the work of its slot, in the version one picks; its orders are quoted to nobody of a company', async () => {
  const [[lead], sent] = await asked(() => talk('lead', CLEAR)); assert.equal(sent.length, 1); assert.equal(lead.end, 'ทำได้'); assert.match(JSON.stringify(lead.shown.pieces), /สิ่งที่ร่างต้องมี/); const [vague] = await talk('lead', 'ทำรายงานให้ที'); assert.equal(vague.end, 'ถามกลับ');
  const [review] = await talk('reviewer', CLEAR); assert.match(JSON.stringify(review.shown.pieces), /ไม่มีอะไรให้แก้/); const [none] = await talk('reviewer', 'สั้น'); assert.equal(none.state, 'failed'); assert.match(none.told, /เล่างานให้ชัดกว่านี้/);
  laySubs(app.context.db, 1, 2); const p = ok(await owner.get(`${at}?agent=lead`)); assert.deepEqual(p.agents.find((a: any) => a.id === 'lead').others, [2]); assert.equal(hideOrders('x You are Lead, version 2. You do one part of the work of the architect. y').includes('one part'), false);
  no(await owner.post(`${at}/${ok(await owner.get(`${at}?agent=lead`)).tries[0].id}/keep`, { version: 1, name: 'x', end: 'did' }), /ทีละตัวกับ agent ของแอปก่อน/);
});

test('the team goes back with the set it belongs to', async () => {
  const use = async () => ok(await owner.post('/api/owner/agents-draft/use', { seen: ok(await owner.get('/api/owner/agents')).draft.print, sure: true })); const done = await use(); assert.equal(done.set.version, 2); assert.equal(done.sets[0].changes.length, 3);
  assert.ok(ok(await owner.get('/api/owner/agents')).rows[0].nodes.filter((n: any) => n.slot && n.who).every((n: any) => n.who.proof.tried && !n.who.proof.real), 'a talk with the team tried each of them');
  ok(await seat('ask', null)); const { draft } = ok(await owner.get('/api/owner/agents')); assert.deepEqual(draft.changes.map((c: any) => c.words), ['คุยและถามกลับ: Lead รุ่น 1 → Architect ทำเอง']); ok(await seat('ask', 'lead')); assert.equal(ok(await owner.get('/api/owner/agents')).draft, null);
  ok(await owner.post('/api/owner/agents-sets/1/use')); assert.equal(ok(await owner.get(at)).agent.helpers, 0); ok(await owner.post('/api/owner/agents-sets/2/use')); assert.equal(ok(await owner.get(at)).agent.helpers, 3);
});

test('a maker of any company gets the draft of the team in use, reads who did what, and sees no order; it is counted and paid for as one draft', async () => {
  const maker = await app.login('builder2'), admin = await app.login('admin'), mine = maker.in(ok(await maker.post('/api/projects', { name: 'รีวิว', about: 'x', from: 'draft' })).id), brief = { simulated: true, brief: CLEAR };
  const [d, sent] = await asked(async () => ok(await mine.post('/api/architect/draft', brief))); assert.deepEqual(sent.map((r) => r.agent!.slot), ['ask', 'layout', 'main', 'check']); assert.equal(d.result, 'draft'); assert.deepEqual(d.team.parts.map((p: any) => [p.by, p.alone]), [['Lead', false], ['Node Designer', false], ['Architect', false], ['Reviewer', false]]); assert.doesNotMatch(JSON.stringify(d), /You are|<brief>/);
  const row = ok(await admin.get('/api/admin/app-agents')).agents.find((a: any) => a.id === 'architect'); assert.deepEqual([row.helpers, row.sums.calls, row.notes], [3, 4, null]); assert.equal(ok(await maker.get('/api/app-agents')).agents.architect.helpers, 3);
  // questions back, and what must not be built, end it before the main one is asked
  assert.equal(ok(await mine.post('/api/architect/draft', { simulated: true, brief: 'ทำรายงานให้ที' })).result, 'ask'); const [no_] = await asked(async () => ok(await mine.post('/api/architect/draft', brief)), (r) => (r.agent?.slot === 'ask' ? { result: 'must-not', questions: [], cannot: [], mustNot: 'เก็บเลขบัตร', musts: [] } : undefined)); assert.deepEqual([no_.result, no_.why], ['must-not', 'เก็บเลขบัตร']);
  // stopped for safety by the owner of the app: the draft still comes
  ok(await owner.post('/api/owner/agents/node-designer/stop', { version: 1, why: 'วางผังผิด' })); const [stopped, few] = await asked(async () => ok(await mine.post('/api/architect/draft', brief))); assert.deepEqual([stopped.result, few.length, stopped.team.parts[1].alone], ['draft', 3, true]); assert.match(stopped.team.parts[1].why, /วางผังผิด/); ok(await owner.post('/api/owner/agents/node-designer/stop', { version: 1, on: true }));
  // while it works: which part, and a press that stops it
  let part: any = null; const [halted] = await asked(async () => mine.post('/api/architect/draft', brief), () => { if (!part) { part = 'asked'; void mine.get('/api/architect/progress').then((r) => { part = r.data.now; }); void mine.post('/api/architect/stop'); } return undefined; }).catch((e) => [e]); assert.ok(halted.status === 409 || halted.data.result === 'draft'); assert.equal(ok(await mine.get('/api/architect/progress')).now, null);
  assert.equal((await (await app.login('staff')).post('/api/architect/stop')).status, 403);
});

test('a helper that reads what stands in the notes works for a company only after its admin said yes', async () => {
  const sub = ok(await owner.post('/api/owner/agents-sub', { slot: 'brain', name: 'คนค้น', orders: 'You find sentences.', model: 'claude-sonnet-5-6', effort: 'low' })); assert.equal(sub.agent, 'helper'); no(await owner.post('/api/owner/agents-sub', { slot: 'brain', name: 'คนค้น', orders: 'x', model: 'claude-sonnet-5-6', effort: 'low' }), /ชื่อนี้แล้ว/); no(await owner.post('/api/owner/agents-sub', { slot: 'tool', name: 'y', orders: 'x', model: 'claude-sonnet-5-6', effort: 'low' }), /ไม่รันโค้ด/); no(await owner.post('/api/owner/agents-sub', { slot: 'brain', name: 'y', orders: 'x', model: 'nothing', effort: 'low' }), /ไม่มีโมเดล/);
  ok(await owner.post('/api/owner/agents-draft/use', { seen: ok(await owner.get('/api/owner/agents')).draft.print, sure: true })); const [maker, admin, clinic] = [(await app.login('builder2')), await app.login('admin'), await app.login('clinic-builder')], notes = async (who: Client) => { const at_ = who.in(ok(await who.post('/api/projects', { name: `n${Math.random()}`, about: 'x', from: 'draft' })).id); ok(await at_.post('/api/notes', { name: 'การคืน', text: 'คืนได้ภายใน 7 วัน', seen: null })); return (await asked(async () => ok(await at_.post('/api/architect/draft', { simulated: true, brief: CLEAR })))).at(1) as AskRequest[]; };
  assert.ok((await notes(maker)).every((r) => r.agent!.slot !== 'brain' && !r.prompt.includes('7 วัน'))); assert.equal(ok(await admin.get('/api/admin/app-agents')).agents.find((a: any) => a.id === 'architect').notes, false);
  ok(await admin.put('/api/admin/app-agents/architect', { notes: true })); assert.ok((await notes(maker)).some((r) => r.agent!.slot === 'brain' && r.prompt.includes('7 วัน'))); assert.ok((await notes(clinic)).every((r) => r.agent!.slot !== 'brain'), 'the yes of one company is of no other');
  ok(await admin.put('/api/admin/app-agents/architect', { notes: false })); assert.ok((await notes(maker)).every((r) => r.agent!.slot !== 'brain')); assert.match(ok(await admin.get('/api/admin/log?kind=app-agent')).rows.map((r: any) => r.about).join('|'), /อ่านเนื้อหาโน้ตได้/);
});

test('one file from the lab: laid out as the folder that is read, checked before and after, and a helper goes from it into its slot', async () => {
  const file = fs.readFileSync(path.join(ROOT, 'docs/agent-package/asker-v1.agent.json'), 'utf8'), change = (f: (i: any) => void) => { const i = JSON.parse(file); f(i); return JSON.stringify(i); }, give = (text: string) => owner.post('/api/owner/agents-file', { text }), sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex'), put = (i: any, text: string) => { i.files[0].text = text; i.files[0].sha256 = sha(text); };
  no(await give('not json'), /อ่านไฟล์นี้ไม่ออก/); no(await give('[1]'), /อ่านไฟล์นี้ไม่ออก/); no(await give(change((i) => { i.format = 'touchstone.agent/9'; })), /touchstone\.agent\/9/); no(await give(change((i) => { i.kind = 'step'; })), /ทำงานในขั้นของ workflow ยัง import ไม่ได้/); no(await give(change((i) => { i.files[0].text += 'x'; })), /ไม่ตรงกับที่ Agent Lab บอกไว้/); no(await give(change((i) => { delete i.files[0].text; })), /ไม่มีเนื้อ/); no(await give(change((i) => { i.agent = '../x'; })), /ไม่ได้บอกรหัส/); no(await give(change((i) => { i.files.push({ path: '../../evil.sh', text: 'x', sha256: 'x' }); })), /evil\.sh/); no(await give(change((i) => put(i, 'x'.repeat(70_000)))), /ยาวเกิน/); assert.equal((await give(JSON.stringify({ x: 'x'.repeat(1_100_000) }))).status, 413);
  assert.ok(!fs.existsSync(inboxDir(app.context)) || !fs.readdirSync(inboxDir(app.context)).length, 'nothing was written of what was refused');
  const { folder } = ok(await give(`\uFEFF${file}`)); assert.equal(folder, 'asker-v1'); assert.equal(ok(await give(file)).folder, folder, 'the same file is the same package'); assert.equal(ok(await give(change((i) => { i.changed = 'อื่น'; }))).folder, 'asker-v1-2');
  const pack = async (f: string) => ok(await owner.get('/api/owner/agents-inbox')).packs.find((p: any) => p.folder === f), p = await pack(folder); assert.deepEqual([p.whole, p.kind, p.name, p.slotNames, p.warn], [true, 'subagent', 'คนถาม', [{ id: 'ask', name: 'คุยและถามกลับ' }], []]);
  const wrong = async (f: (i: any) => void) => { const { folder: at_ } = ok(await give(change((i) => { i.version = 5; f(i); }))), got = (await pack(at_)).wrong.join('|'); fs.rmSync(path.join(inboxDir(app.context), at_), { recursive: true }); return got; };
  assert.match(await wrong((i) => { i.slots = { ask: 2 }; }), /ข้อตกลงรุ่น 2 ของช่อง/); assert.match(await wrong((i) => { i.slots = { fly: 1 }; }), /ไม่มีช่อง "fly"/); assert.match(await wrong((i) => { i.slots = { tool: 1 }; }), /ยังใส่ไม่ได้/); assert.match(await wrong((i) => { delete i.slots; }), /ทำช่องไหน/); assert.match(await wrong((i) => { delete i.name; }), /ชื่อ/); assert.match(await wrong((i) => { i.agent = 'architect'; }), /ไม่ซ้ำกับ agent ของแอป/); assert.match(await wrong((i) => put(i, '## part: other\nx')), /ขาดส่วน "system"/); assert.match(await wrong((i) => { i.kind = 'robot'; }), /ไม่รู้จัก agent ชนิด/); assert.match(await wrong((i) => { i.model = 'qwen'; }), /ไม่มีโมเดล/);
  assert.deepEqual(ok(await owner.post(`/api/owner/agents-inbox/${folder}`, { seen: p.print })), { agent: 'asker', version: 1 }); const map = ok(await seat('ask', 'asker')); assert.match(map.draft.changes[0].words, /คนถาม รุ่น 1/); assert.match((await pack('asker-v1-2')).wrong.join(), /มี "คนถาม" รุ่น 1 อยู่แล้ว/);
  assert.equal((await (await app.login('admin')).post('/api/owner/agents-file', { text: file })).status, 403);
});
