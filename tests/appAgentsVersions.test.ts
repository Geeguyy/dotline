// What an update of the app's own agents does, and what it never does: the owner takes a version in, opens it to one company, then to all, and goes back; approved work keeps the version it was approved with;
// the admin's switch; and nobody of a company is ever sent our orders or a word of another company.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { inboxDir } from '../server/appAgents/inbox.ts';
import { quietMeasure } from '../server/appAgents/measure.ts';
import { holdersOf } from '../server/appAgents/holders.ts';
import { hideOrders, printOf, withCode } from '../server/appAgents/shelf.ts';
import { ROOT } from '../server/config.ts';
import type { AskRequest } from '../server/llm.ts';
import { layFiles, LEAVE, sendAndSetLive, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client, admin: Client, maker: Client, clinic: Client, clinicAdmin: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, 'it was not refused'); assert.match(r.data.error, words); };
const lay = (name: string, to = name, change: (info: any) => any = (x) => x) => { const at = path.join(inboxDir(app.context), to); fs.cpSync(path.join(ROOT, 'docs/agent-package', name), at, { recursive: true }); const file = path.join(at, 'package.json'); fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))))); };
const packOf = async (name: string) => ok(await owner.get('/api/owner/agents-inbox')).packs.find((p: any) => p.folder === name), take = async (name: string) => ok(await owner.post(`/api/owner/agents-inbox/${name}`, { seen: (await packOf(name)).print }));
/** what the agents of the app were asked while this went on */
async function asked(work: () => Promise<unknown>): Promise<AskRequest[]> { const real = app.context.llm, sent: AskRequest[] = []; app.context.llm = { ...real, ask: (r) => { if (r.agent) sent.push(r); return real.ask(r); } }; try { await work(); } finally { app.context.llm = real; } return sent; }
const projectOfMine = async (who: Client, extra: object[] = []) => { const id = ok(await who.post('/api/projects', { name: 'ลางาน', about: 'x', from: 'draft' })).id, flow = structuredClone(LEAVE['draft/flow.json']) as { steps: any[] }; flow.steps.splice(2, 0, ...extra); await layFiles(who, id, { ...LEAVE, 'draft/flow.json': flow }); return id; };
const READS = { id: 's9', name: 'AI อ่านตรวจ', who: 'code', does: '', agent: null, skills: [], tools: [], notes: [], kind: 'check', check: [{ rule: 'ai-reads', text: 'ไม่สัญญาเกินโน้ต' }], onFail: { do: 'person' } };
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [owner, admin, maker, clinic, clinicAdmin] = [await app.login('owner'), await app.login('admin'), await app.login('builder2'), await app.login('clinic-builder'), await app.login('clinic-admin')]; });
after(async () => { await quietMeasure(); await app.stop(); });

test('a package: read as text, refused with every reason, and in use nowhere when it is taken in', async () => {
  assert.deepEqual(ok(await owner.get('/api/owner/agents-inbox')).packs, []);
  lay('architect-2'); lay('architect-2', 'bad-contract', (i) => ({ ...i, contract: 7 })); lay('judge-2', 'bad-model', (i) => ({ ...i, model: 'claude-sonnet-5-6' })); lay('architect-2', 'bad-bytes'); fs.appendFileSync(path.join(inboxDir(app.context), 'bad-bytes', 'orders.md'), '\nx'); lay('architect-2', 'bad-extra'); fs.writeFileSync(path.join(inboxDir(app.context), 'bad-extra', 'run.sh'), 'x'); lay('architect-2', 'bad-agent', (i) => ({ ...i, agent: 'nobody' })); lay('architect-2', 'bad-one', (i) => ({ ...i, version: 1 }));
  const { packs } = ok(await owner.get('/api/owner/agents-inbox')), wrong = Object.fromEntries(packs.map((p: any) => [p.folder, p.wrong.join(' ')]));
  assert.equal(wrong['architect-2'], ''); assert.match(wrong['bad-contract'], /ข้อตกลงรุ่น 7/); assert.match(wrong['bad-model'], /ต้องเป็น null/); assert.match(wrong['bad-bytes'], /ไม่ตรงกับที่ไฟล์บอกไว้/); assert.match(wrong['bad-extra'], /run\.sh/); assert.match(wrong['bad-agent'], /ไม่มี agent/); assert.match(wrong['bad-one'], /2 ขึ้นไป/);
  no(await owner.post('/api/owner/agents-inbox/bad-contract', { seen: packs.find((p: any) => p.folder === 'bad-contract').print }), /import ไม่ได้/); no(await owner.post('/api/owner/agents-inbox/architect-2', { seen: 'old' }), /เปลี่ยนไป/); no(await owner.post('/api/owner/agents-inbox/..%2F..', {}), /ไม่พบ/);
  const good = await packOf('architect-2'); assert.deepEqual([good.against.version, good.missing], [1, ['ข้อที่กันไว้ยังไม่ได้สอบ 2 จาก 6']]); assert.match(good.parts.system, /At most two short questions/);
  await take('architect-2'); no(await owner.post('/api/owner/agents-inbox/architect-2', { seen: good.print }), /แล้ว/); assert.match((await packOf('bad-contract')).wrong.join(' '), /มี "Architect" รุ่น 2 อยู่แล้ว/);
  const list = ok(await owner.get('/api/owner/agents')); const nodes = list.rows.flatMap((x: any) => x.nodes).filter((n: any) => n.agent); assert.equal(nodes.length, 10); assert.ok(nodes.every((n: any) => n.version === 1)); assert.deepEqual(nodes.filter((n: any) => n.fresh).map((n: any) => [n.agent, n.fresh]), [['architect', 2]]); assert.ok(list.needs.some((n: any) => /Architect มีรุ่น 2 ที่ยังไม่ได้ใช้/.test(n.words)));
  for (const d of ['bad-contract', 'bad-model', 'bad-bytes', 'bad-extra', 'bad-agent', 'bad-one']) fs.rmSync(path.join(inboxDir(app.context), d), { recursive: true });
});

test('a package says where it comes from and what it was measured on; what does not fit is a warning or a gap in words, and never a refusal', async () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/AGENT-PACKAGE.md'), 'utf8'), agent = (parts: object, model: string | null, limits: object) => printOf({ ...withCode('risk'), parts: parts as any, model, effort: 'low', limits });
  assert.equal(agent({ system: 'Answer in Thai.' }, 'claude-sonnet-5-6', { seconds: 60 }), /with the answer `([0-9a-f]{6})`/.exec(doc)![1]); for (const [, id, print] of doc.split('Version 1 today:')[1].split('\n')[0].matchAll(/`([a-z]+)` ([0-9a-f]{6})/g)) assert.equal(printOf(withCode(id)), print);
  const read = async (from: string, change: (i: any) => any) => { lay(from, 'tried', change); const p = await packOf('tried'); fs.rmSync(path.join(inboxDir(app.context), 'tried'), { recursive: true }); return p; }, ev = (i: any, more: object) => ({ ...i, version: 3, evidence: { ...i.evidence, ...more } });
  const good = await read('architect-2', (i) => ({ ...i, version: 3, lab: { round: 4 }, anything: 1 })); assert.deepEqual([good.whole, good.warn], [true, []]); assert.match(good.evidence.join('|'), /ข้อที่กันไว้เทียบกับรุ่น 1: เดิมผ่าน 2 ใหม่ผ่าน 3 จาก 4 ดีกว่าเดิม\|สอบกับ Claude Sonnet 5\.6 effort high/);
  const p = async (change: (i: any) => any, from = 'architect-2') => { const x = await read(from, change); assert.equal(x.whole, true, x.wrong.join()); return [x.warn.join('|'), x.missing.join('|'), x.evidence.join('|')]; };
  assert.match((await p((i) => ({ ...i, version: 3, base: undefined })))[0], /ไม่ได้บอกว่าเริ่มแก้จากรุ่นไหน/); assert.match((await p((i) => ({ ...i, version: 3, base: { version: 1, print: 'ffffff' } })))[0], /ไม่ตรงกับรุ่น 1/); assert.match((await p((i) => ({ ...i, version: 3, base: { version: 9 } })))[0], /แอปนี้ไม่มี/);
  assert.match((await p((i) => ({ ...i, version: 3, limits: { seconds: 60, max_calls: 3 } })))[0], /ไม่มีเพดาน max_calls/);
  assert.match((await p((i) => ev(i, { model: 'claude-haiku-5-5', effort: 'low' })))[1], /แต่จะทำงานกับ Claude Sonnet 5\.6 ซึ่งยังไม่ได้สอบ\|สอบที่ effort low แต่จะทำงานที่ effort high/); assert.doesNotMatch((await p((i) => ev(i, { model: 'claude-haiku-5-5', byModel: { 'claude-sonnet-5-6': { dev: { passed: 1, of: 2 } } } })))[1], /ยังไม่ได้สอบ\|สอบที่|แต่จะทำงานกับ/);
  assert.match((await p((i) => ev(i, { against: undefined })))[1], /บอกไม่ได้ว่าดีขึ้นไหม/); assert.match((await p((i) => ev(i, { against: { version: 1, held: { passed: 4, done: 4, of: 6 } } })))[2], /แย่กว่าเดิม/); assert.match((await p((i) => ev(i, { against: { version: 1, held: { passed: 3, done: 4, of: 6 } } })))[2], /เท่าเดิม/); assert.match((await p((i) => ev(i, { against: { version: 1, held: { passed: 1, done: 2, of: 6 } } })))[1], /สอบไม่เท่ากัน/); assert.match((await p((i) => ev(i, { cases: 'x' })))[1], /ข้อสอบชุดไหน/);
  // nothing at all in it, or nonsense: every gap is named and nothing breaks
  for (const evidence of [undefined, 'x', { dev: 1, held: { of: 'x' }, byModel: [], against: 7, model: 4 }]) assert.match((await p((i) => ({ ...i, version: 3, evidence })))[1], /ไม่มีผลของข้อที่ใช้ตอนฝึก.*ไม่ได้บอกว่าสอบกับโมเดลไหน.*AI จริง/);
  // an agent in jobs: the models of released work that it was not examined on, as numbers without a name
  const live = holdersOf(app.context).filter((h) => h.agent === 'judge' && h.live); assert.ok(live.length); const model = live[0].models[0], j = await p((i) => ({ ...i, version: 3, evidence: { ...i.evidence, model: 'claude-haiku-5-5', byModel: {} } }), 'judge-2'); assert.match(j[1], new RegExp(`มี ${live.filter((h) => h.models.includes(model)).length} workflow ที่ใช้งานอยู่กับ`)); for (const h of live) assert.ok(!j.join().includes(h.name));
  no(await owner.post('/api/owner/agents-inbox/architect-2', {}), /แล้ว/);
});

/** a change into the draft, and the whole draft in use */
const change = async (body: object) => ok(await owner.put('/api/owner/agents-draft', body)), use = async () => { const { draft } = ok(await owner.get('/api/owner/agents')); return owner.post('/api/owner/agents-draft/use', { seen: draft?.print, sure: true }); }, node = (page: any, id: string) => page.rows.flatMap((x: any) => x.nodes).find((n: any) => n.agent === id);

test('Architect 2: a change waits in the draft, one press puts it in use for the whole app, and an earlier set comes back whole', async () => {
  const mine = maker.in(await projectOfMine(maker)), theirs = clinic.in(await projectOfMine(clinic)), draft = async () => (await asked(async () => { ok(await mine.post('/api/architect/draft', { simulated: true, brief: 'ทำรายงานให้ที' })); ok(await theirs.post('/api/architect/draft', { simulated: true, brief: 'ทำรายงานให้ที' })); })).map((r) => [r.agent!.version, r.effort, /At most two/.test(r.system)]);
  const one = [1, 'medium', false], two = [2, 'high', true]; assert.deepEqual(await draft(), [one, one]); no(await use(), /ไม่มีอะไรเปลี่ยน/); no(await owner.put('/api/owner/agents-draft', { agent: 'architect', version: 5 }), /ไม่มีรุ่นนี้/);
  // in the draft: the map shows it, nobody works with it, and it says that it was not tried
  const waits = await change({ agent: 'architect', version: 2 }); assert.deepEqual([node(waits, 'architect').version, node(waits, 'architect').changed, waits.draft.changes.map((c: any) => [c.words, c.untried])], [2, true, [['Architect รุ่น 1 → รุ่น 2', true]]]); assert.deepEqual(await draft(), [one, one]);
  assert.equal((await change({ agent: 'architect', version: 1 })).draft, null, 'back to what is in use: no draft'); await change({ agent: 'architect', version: 2 }); await change({ agent: 'english', off: true });
  ok(await owner.post('/api/owner/agents-measure', { agent: 'architect', versions: [1, 2] })); await quietMeasure(); const read = ok(await owner.get('/api/owner/agents')); assert.deepEqual(read.draft.changes.map((c: any) => c.untried), [false, false]); assert.equal(node(read, 'architect').proof.score, null, 'what the stand-in answered is no score'); assert.match(read.draft.changes[1].stops, /ใช้ไม่ได้ที่ "คำสั่งของขั้น" ทุกบริษัท/);
  no(await owner.post('/api/owner/agents-draft/use', { seen: 'x' }), /อ่านใหม่/); if (ok(await owner.get('/api/owner/agents')).draft?.changes.some((c: any) => c.unexamined)) no(await owner.post('/api/owner/agents-draft/use', { seen: ok(await owner.get('/api/owner/agents')).draft.print }), /ยังไม่มีผลสอบกับ AI จริง/); /* a version no real AI examined goes into use only ticked */ const done = ok(await use()); assert.deepEqual([done.draft, done.set.version, done.sets.map((x: any) => [x.version, x.changes.length])], [null, 2, [[1, 2]]]); assert.deepEqual(await draft(), [two, two], 'every company, from the next press');
  assert.deepEqual([ok(await maker.get('/api/app-agents')).agents.architect.version, ok(await clinic.get('/api/app-agents')).agents.architect.version], [2, 2]);
  assert.match(ok(await maker.get('/api/app-agents')).agents.english.no, /เจ้าของแอปปิด/);
  // a waiting draft is never thrown away by going back
  await change({ agent: 'group', gone: true }); no(await owner.post('/api/owner/agents-sets/1/use'), /มีร่างที่ยังไม่ได้ใช้/); ok(await owner.post('/api/owner/agents-draft/drop')); no(await owner.post('/api/owner/agents-sets/9/use'), /ไม่พบชุดนี้/); no(await owner.post('/api/owner/agents-sets/2/use'), /อยู่แล้ว/);
  const back = ok(await owner.post('/api/owner/agents-sets/1/use')); assert.deepEqual([back.set.version, node(back, 'architect').version, node(back, 'english').off, node(back, 'architect').fresh], [1, 1, false, null], 'a version that was used once is not new any more'); assert.deepEqual(await draft(), [one, one]);
  const a = ok(await owner.get('/api/owner/agents/architect')); assert.deepEqual(a.versions.map((v: any) => [v.version, v.inUse, v.sums.calls]), [[1, true, 6], [2, false, 2]]); assert.deepEqual(a.log.map((l: any) => l.words), ['Architect รุ่น 2 → รุ่น 1 (ย้อนกลับ)', 'Architect รุ่น 1 → รุ่น 2']); assert.ok(a.companies.every((c: any) => !('version' in c)));
  ok(await owner.post('/api/owner/agents-sets/2/use')); assert.deepEqual(await draft(), [two, two], 'and forward again'); ok(await owner.post('/api/owner/agents-sets/1/use'));
});

test('taken out and brought back: a maker reads why the button is gone, and approved work goes on', async () => {
  const mine = maker.in(await projectOfMine(maker)), go = () => mine.post('/api/architect/draft', { simulated: true, brief: 'ทำรายงานให้ที' }); const out = await change({ agent: 'architect', gone: true }); assert.match(out.draft.changes[0].stops, /หายไปจาก "ให้ agent สร้าง"/); assert.deepEqual(out.store.map((x: any) => x.id), ['architect']); ok(await go()); ok(await use()); no(await go(), /เจ้าของแอปเอา "Architect" ออกแล้ว/);
  no(await owner.post('/api/owner/agents-playground', { agent: 'architect', message: 'x' }), /ถูกเอาออก/); await change({ agent: 'architect', gone: false }); ok(await use()); ok(await go());
});

test('the owner’s own version: the same checks as a package, it waits in the draft, and its words are shown to no company', async () => {
  const { parts } = withCode('architect'), make = (b: object) => owner.post('/api/owner/agents/architect/versions', { from: 1, parts, model: 'claude-sonnet-5-6', effort: 'medium', seconds: 180, changed: 'ตอบสั้นลง', ...b });
  no(await make({}), /ยังไม่ได้แก้อะไร/); no(await make({ parts: { system: ' ' } }), /ขาดส่วน/); no(await make({ parts: { system: 'x' }, changed: '' }), /บอกก่อน/); no(await make({ parts: { system: 'x' }, model: 'gpt' }), /ไม่มีโมเดล/); no(await make({ parts: { system: 'x' }, effort: 'wild' }), /ไม่มี effort/); no(await make({ parts: { system: 'x' }, seconds: 5 }), /10 ถึง 600/); no(await make({ from: 77 }), /ไม่มีรุ่นที่จะเริ่ม/);
  assert.match(JSON.stringify((await owner.post('/api/owner/agents/brain-ask/versions', { from: 1, parts: { ...withCode('brain-ask').parts, 'project-names': 'no hole' }, changed: 'x' })).data), /ต้องมี \{names\}/);
  const words = `${parts.system}\n- Our own secret line for this test.`, { version } = ok(await make({ parts: { system: words } })); assert.equal(version, 3); const map = ok(await owner.get('/api/owner/agents')); assert.deepEqual([node(map, 'architect').version, map.draft.changes.length], [3, 1]);
  const a = ok(await owner.get('/api/owner/agents/architect')), v = a.versions.at(-1); assert.deepEqual([v.from, v.changed, v.parts.system, v.takenBy], ['hand', 'ตอบสั้นลง', words, a.versions[1].takenBy]); assert.equal(hideOrders(`x ${words} y`).includes('secret line'), false);
  ok(await owner.post('/api/owner/agents-draft/drop')); app.context.db.prepare('DELETE FROM app_agent_versions WHERE version = 3').run();
});

test('judge 2: work that was approved goes on with 1; its maker tries 2 in the draft and makes a new version; whoever approves reads it by name', async () => {
  const id = await projectOfMine(maker, [READS]), mine = maker.in(id), judges = async (work: () => Promise<unknown>) => (await asked(work)).filter((r) => r.agent!.id === 'judge').map((r) => r.agent!.version);
  // the stand-in judges nothing, so the case that has to pass is one for code
  await layFiles(maker, id, { 'draft/cases.json': { cases: [{ id: 'C-1', name: 'ลาพักร้อน', given: 'ลาพักร้อนได้กี่วัน', expect: '10 วัน', off: null }] } });
  ok(await mine.post('/api/draft/test')); assert.equal(ok(await mine.post('/api/draft/publish', {})).version, 'v1'); ok(await mine.post('/api/evals', { version: 'v1' })); ok(await sendAndSetLive(mine, admin, 'v1'));
  const job = async () => { ok(await mine.post('/api/jobs', { input: { question: 'ลาพักร้อนได้กี่วัน' } })); await settle(app); };
  assert.deepEqual(await judges(job), [1]);
  lay('judge-2'); await take('judge-2'); assert.match((await change({ agent: 'judge', version: 2 })).draft.changes[0].stops, /\d+ workflow ที่อนุมัติแล้วใช้รุ่นเดิมต่อ/); ok(await use());
  assert.deepEqual(await judges(job), [1], 'an update of ours changes no approved work'); assert.deepEqual(await judges(() => mine.post('/api/draft/test')), [1], 'nor a draft by itself');
  const step = ok(await mine.get('/api/app-agents/steps')).agents[0]; assert.deepEqual([step.id, step.version, step.inUse, step.offer.version, step.offer.changed], ['judge', 1, 1, 2, 'จับตัวเลขที่ไม่ตรงกับโน้ตได้ดีขึ้น']);
  no(await mine.post('/api/app-agents/steps/judge', { version: 3 }), /ไม่มีรุ่น 3/); no(await mine.post('/api/app-agents/steps/risk', { version: 2 }), /ไม่มีขั้น/);
  ok(await mine.post('/api/app-agents/steps/judge', { version: 2 })); assert.deepEqual(await judges(() => mine.post('/api/draft/test')), [2]);
  assert.equal(ok(await mine.post('/api/draft/publish', { why: 'ใช้ agent ตรวจรุ่นใหม่' })).version, 'v2'); assert.deepEqual(await judges(job), [1], 'v2 is not in use yet');
  ok(await mine.post('/api/evals', { version: 'v2' })); ok(await mine.post('/api/reviews', { version: 'v2', note: 'ลองแล้ว' })); const review = ok(await admin.get('/api/admin/reviews')).waiting.find((r: any) => r.version === 'v2');
  assert.deepEqual(review.changes.filter((c: any) => /Agent ของแอป/.test(c.label)).map((c: any) => [c.label, c.before, c.after]), [['Agent ของแอป "ตรวจคำตอบตามกฎ"', 'รุ่น 1', 'รุ่น 2']]); assert.equal(review.risk.level, 'high');
  ok(await admin.post(`/api/admin/reviews/${review.id}/approve`, { against: 'v1', off: [] })); ok(await mine.post('/api/versions/live', { version: 'v2', reason: 'ผ่านแล้ว', against: 'v1' })); assert.deepEqual(await judges(job), [2]);
  // held: it cannot be closed or switched off, and going back changes no approved work either
  await change({ agent: 'judge', version: 1 }); ok(await use()); const page = ok(await owner.get('/api/owner/agents/judge')), v2 = page.versions.find((v: any) => v.version === 2); assert.ok(v2.held >= 1); assert.ok(!JSON.stringify(page).includes('ลางาน') && !JSON.stringify(page).includes(id)); assert.deepEqual(await judges(job), [2]);
  // taken out of the app it still does the work it was approved for; switched off it does none, and a person reads instead
  await change({ agent: 'judge', gone: true }); ok(await use()); assert.deepEqual(await judges(job), [2]); no(await mine.post('/api/app-agents/steps/judge', { version: 1 }), /เอา agent .* ออก/); await change({ agent: 'judge', gone: false }); await change({ agent: 'judge', off: true }); ok(await use()); assert.deepEqual(await judges(job), []); await change({ agent: 'judge', off: false }); ok(await use()); assert.deepEqual(await judges(job), [2]);
  no(await admin.put('/api/admin/app-agents/judge', { on: false }), /ปิดไม่ได้ .*"ลางาน"/);
  // stopped, for safety: at once, with a reason; the step hands the job to a person, who reads why it came
  no(await owner.post('/api/owner/agents/judge/stop', { version: 2 }), /เหตุผล/); ok(await owner.post('/api/owner/agents/judge/stop', { version: 2, why: 'ปล่อยตัวเลขผิดผ่าน' })); assert.deepEqual(await judges(job), []);
  const last = app.context.db.prepare('SELECT jobs.state, steps.detail, steps.ok FROM jobs JOIN runs ON runs.job_id = jobs.id JOIN steps ON steps.run_id = runs.id WHERE jobs.project = ? AND steps.step = ? ORDER BY steps.id DESC LIMIT 1').get(id, 's9') as any; assert.deepEqual([last.state, last.ok], ['waiting', 0]); assert.match(last.detail, /หยุด agent .* รุ่น 2/);
  no(await mine.post('/api/evals', { version: 'v2' }), /ทดสอบตอนนี้ไม่ได้/); ok(await owner.post('/api/owner/agents/judge/stop', { version: 2, on: true })); assert.deepEqual(await judges(job), [2]);
});

test('the reply workflow, whose versions are settings: v1 to v3 ask version 1, and a new version may hold another', async () => {
  const mine = (await app.login('builder')).in('customer-reply'), s = ok(await mine.get('/api/app-agents/steps')); assert.deepEqual([s.draft, s.agents.map((a: any) => a.version)], [false, [1]]);
  await change({ agent: 'judge', version: 2 }); ok(await use()); const made = ok(await mine.put('/api/workflows/draft', { basedOn: 'v2', changes: { agents: { judge: 2 } }, why: 'ลองรุ่นใหม่ของตัวตรวจ' })); assert.deepEqual(made.config.agents, { judge: 2 });
  no(await mine.put('/api/workflows/draft', { basedOn: 'v2', changes: { agents: { judge: 9 } }, why: 'x' }), /ไม่ใช่รุ่นที่แอปใช้อยู่/);
  // a recorded answer of version 1 is never replayed as one of version 2
  const t = ok(await mine.post('/api/evals', { version: made.id })); assert.ok(t.results.some((r: any) => /ไม่มีคำตอบที่อัดไว้/.test(r.why))); assert.equal(ok(await mine.post('/api/evals', { version: 'v2' })).passed, true);
});

test('the switch of the admin: off, the maker is told who can open it; for some people only; on again', async () => {
  const mine = maker.in(await projectOfMine(maker)), go = () => mine.post('/api/architect/draft', { simulated: true, brief: 'ทำรายงานให้ที' }), set = (b: object) => admin.put('/api/admin/app-agents/architect', b);
  ok(await set({ on: false })); no(await go(), /ผู้ดูแลปิด "Architect" ไว้/); assert.match(ok(await maker.get('/api/app-agents')).agents.architect.no, /ผู้ดูแล/); assert.equal(ok(await clinic.get('/api/app-agents')).agents.architect.no, null);
  ok(await set({ on: true })); ok(await go()); const makers = ok(await admin.get('/api/admin/app-agents')).makers;
  const me = ok(await maker.get('/api/me')); const someone = makers.find((m: any) => m.id !== me.id); ok(await set({ people: [someone.id] })); no(await go(), /เฉพาะบางคน/); ok(await set({ people: null })); ok(await go());
  no(await set({ people: [] }), /อย่างน้อยหนึ่งคน/); no(await set({ people: [999999] }), /เลือกผู้สร้าง/);
  assert.match(ok(await admin.get('/api/admin/log?kind=app-agent')).rows.map((r: any) => r.about).join(' | '), /"Architect" · เปิด ให้ทุกคนที่สร้าง.*"Architect" · ปิด/s);
});

test('nobody of a company reaches the pages of the owner, and nothing they are sent quotes our orders or names another company', async () => {
  const staff = await app.login('staff'), all = [maker, admin, staff, clinic];
  for (const who of all) for (const at of ['/api/owner/agents', '/api/owner/agents/architect', '/api/owner/agents-inbox', '/api/owner/agents-measure']) assert.equal((await who.get(at)).status, 403);
  assert.equal((await staff.get('/api/app-agents')).status, 403); assert.equal((await maker.get('/api/admin/app-agents')).status, 403); assert.equal((await maker.get('/api/lab')).status, 404); assert.equal((await owner.get('/api/admin/app-agents')).status, 404);
  const jobs = app.context.db.prepare("SELECT jobs.id, jobs.project FROM jobs JOIN steps JOIN runs ON runs.id = steps.run_id AND runs.job_id = jobs.id WHERE steps.llm_mode IS NOT NULL GROUP BY jobs.id").all() as { id: string; project: string }[]; assert.ok(jobs.length);
  // a row from before orders were hidden: it is hidden when it is read
  const { reply } = withCode('judge').parts; app.context.db.prepare('UPDATE steps SET input_text = ? WHERE step = ?').run(`คำสั่งระบบ:\n${reply}\n\nข้อความที่ส่ง:\nx`, 's9');
  const read = [ok(await admin.get('/api/admin/app-agents')), ok(await maker.get('/api/app-agents')), ...await Promise.all(jobs.map(async (j) => ok(await admin.in(j.project).get(`/api/jobs/${j.id}/trace`)))), ...await Promise.all(jobs.map(async (j) => ok(await admin.in(j.project).get(`/api/jobs/${j.id}/rows`))))].map((x) => JSON.stringify(x)).join('\n');
  for (const id of ['architect', 'judge', 'risk', 'brain-ask']) for (const [part, words] of Object.entries(withCode(id).parts)) assert.ok(!read.includes(JSON.stringify(words.split('{')[0]).slice(1, 80)), `${id} ${part}`);
  assert.ok(!read.includes('Compare every number') && !/SkillLab/i.test(read)); const own = JSON.stringify(ok(await admin.get('/api/admin/app-agents'))); for (const c of app.context.companies.filter((x) => x.id !== 'home')) assert.ok(!own.includes(c.name));
});

test('the made-up example walks the whole way, says that it is one, and leaves nothing behind when it is taken away', async () => {
  const { db } = app.context, way = async () => { const w = ok(await owner.get('/api/owner/agents/architect')).way; return w && [w.version, w.at]; }, tables = ['app_agent_versions', 'app_agent_measures', 'app_agent_measure_cells', 'app_agent_tries'], rows = () => tables.map((t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n), start = ok(await owner.get('/api/owner/agents')).set.version;
  const before = rows(), { folder } = ok(await owner.post('/api/owner/agents-example')); no(await owner.post('/api/owner/agents-example'), /มีตัวอย่างอยู่แล้ว/); const p = await packOf(folder); assert.deepEqual([p.whole, p.example, p.warn, p.version], [true, true, [], 3]); assert.match(p.changed, /ตัวอย่าง/); assert.deepEqual(await way(), [3, 1]);
  await take(folder); assert.deepEqual(await way(), [3, 2]); ok(await owner.post('/api/owner/agents-measure', { agent: 'architect', versions: [1, 3] })); await quietMeasure(); assert.deepEqual(await way(), [3, 3]);
  await change({ agent: 'architect', version: 3 }); ok(await use()); assert.equal(await way(), null); no(await owner.post('/api/owner/agents-example/drop'), /เลือกรุ่นอื่นก่อน/); ok(await owner.post(`/api/owner/agents-sets/${start}/use`));
  ok(await owner.post('/api/owner/agents-example/drop')); assert.equal(await packOf(folder), undefined); assert.ok(await packOf('architect-2'), 'only the example goes'); assert.deepEqual(rows(), before); assert.equal((db.prepare('SELECT COUNT(*) AS n FROM app_agent_calls WHERE version = 3').get() as { n: number }).n, 0); assert.ok(!ok(await owner.get('/api/owner/agents')).sets.some((x: any) => JSON.stringify(x.changes).includes('รุ่น 3')));
  const posts = ['agents-example', 'agents-example/drop', 'agents-draft/drop', 'agents-draft/use', 'agents-sets/1/use', 'agents/architect/versions']; for (const who of [admin, maker]) { for (const to of posts) assert.equal((await who.post(`/api/owner/${to}`)).status, 403, to); assert.equal((await who.put('/api/owner/agents-draft', { agent: 'risk', off: true })).status, 403); }
});
