// Import from a made-up Lab through the one reader, and the rules of CONTRACT.md 8, each with a test: what is refused, what is only said, a test approval, a withdrawn version, a team laid into the draft as one,
// and the whole walk: connect, see, import, put in use by the press, identityOf changes, go back; with Lab closed the app works on. No AI is asked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { identityOf } from '../server/appAgents/door.ts';
import { harnessHere } from '../server/appAgents/link/harness.ts';
import { printOf, withCode } from '../server/appAgents/shelf.ts';
import { agentPackage, fakeLabShelf, sha, SHELF_TOKEN, teamPackage } from './fakes/fakeLabShelf.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, lab: Awaited<ReturnType<typeof fakeLabShelf>>, owner: Client;
before(async () => { delete process.env.DOTLINE_LAB_LINK_ENV; app = await startTestApp({ latest: true, madeMode: 'stand-in' }); lab = await fakeLabShelf(); owner = await app.login('owner'); });
after(async () => { delete process.env.DOTLINE_LAB_LINK_ENV; await lab.stop(); await app.stop(); });
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, `not refused: ${JSON.stringify(r.data).slice(0, 300)}`); assert.match(r.data.error, words); };
const sync = async () => ok(await owner.post('/api/owner/lab-link/sync', {}));
const take = (kind: string, id: string, version: number) => owner.post('/api/owner/lab-link/import', { kind, id, version });
const shelfOf = () => app.context.db.prepare('SELECT agent, version, package_sha256 FROM app_agent_versions UNION ALL SELECT agent, version, package_sha256 FROM app_subagents ORDER BY 1, 2').all();
const use = async () => { const { draft } = ok(await owner.get('/api/owner/agents')); return owner.post('/api/owner/agents-draft/use', { seen: draft?.print, sure: true }); };

test('connect, and see for each role what works, what is on the shelf and what Lab has', async () => {
  lab.put({ kind: 'agent', id: 'architect', role: 'architect', version: 2, status: 'approved', bytes: agentPackage('architect', 'architect', 2) });
  const page = ok(await owner.put('/api/owner/lab-link', { base: lab.base, token: SHELF_TOKEN }));
  assert.equal(page.link.state, 'connected'); assert.equal(page.harness, harnessHere());
  const arch = page.roles.find((r: any) => r.role === 'architect'); assert.deepEqual([arch.now.agent, arch.now.version], ['architect', 1]); assert.deepEqual(arch.lab.map((v: any) => [v.id, v.version, v.status, v.here]), [['architect', 2, 'approved', null]]);
  assert.ok(page.roles.some((r: any) => r.role === 'slot:check'), 'slots are roles too'); assert.ok(page.roles.some((r: any) => r.role === 'tool-evaluator'));
});

test('refused: unknown format, hash, role, contract, a tool or permission not granted, other bytes under the same version; only the refusal is kept', async () => {
  const before1 = shelfOf();
  const cases: [string, Buffer, RegExp][] = [
    ['x-format', Buffer.from(JSON.stringify({ format: 'touchstone.agent/9', agent: 'x-format', version: 1 })), /ไม่ใช่ agent จาก Agent Lab ที่แอปนี้อ่านได้/],
    ['x-role', agentPackage('x-role', 'architect', 1, { role: 'nobody' }), /ไม่มีบทบาท "nobody"/],
    ['x-contract', agentPackage('x-contract', 'architect', 1, { contract: 9 }), /ข้อตกลงรุ่น 9/],
    ['x-tool', agentPackage('x-tool', 'architect', 1, { tools: ['send-mail'] }), /เครื่องมือ "send-mail"/],
    ['x-net', agentPackage('x-net', 'architect', 1, { permissions: { network: true, files: 'none', tools: [], delegates_to: [] } }), /อินเทอร์เน็ต/],
    ['x-files', agentPackage('x-files', 'architect', 1, { permissions: { network: false, files: 'write', tools: [], delegates_to: [] } }), /ไฟล์/],
    ['x-hand', agentPackage('x-hand', 'architect', 1, { permissions: { network: false, files: 'none', tools: [], delegates_to: ['judge'] } }), /ส่งงานต่อ/],
  ];
  for (const [id, bytes] of cases) lab.put({ kind: 'agent', id, role: 'architect', version: 1, status: 'approved', bytes });
  await sync();
  for (const [id, , words] of cases) no(await take('agent', id, 1), words);
  // a file whose orders were changed after its hash was written
  const bad = JSON.parse(agentPackage('x-bytes', 'architect', 1).toString()); bad.files[0].text += 'x'; lab.put({ kind: 'agent', id: 'x-bytes', role: 'architect', version: 1, status: 'approved', bytes: Buffer.from(JSON.stringify(bad)) }); await sync();
  no(await take('agent', 'x-bytes', 1), /ไม่ตรงกับที่ Agent Lab บอกไว้/);
  assert.deepEqual(shelfOf(), before1, 'nothing came onto the shelf'); assert.ok(app.context.db.prepare('SELECT COUNT(*) AS n FROM lab_link_refusals').get()!.n as number >= cases.length + 1);
  // same (agent, version) with other bytes: one that is on the shelf already, from a file chosen by hand
  ok(await owner.post('/api/owner/agents-file', { text: agentPackage('architect', 'architect', 3, {}, 'One text.').toString() }));
  const folder = ok(await owner.get('/api/owner/agents-inbox')).packs.find((p: any) => p.version === 3 && p.agent === 'architect'); ok(await owner.post(`/api/owner/agents-inbox/${folder.folder}`, { seen: folder.print }));
  lab.put({ kind: 'agent', id: 'architect', role: 'architect', version: 3, status: 'approved', bytes: agentPackage('architect', 'architect', 3, {}, 'Another text.') }); await sync();
  no(await take('agent', 'architect', 3), /อยู่แล้ว แต่เนื้อไม่ตรงกัน/);
});

test('said, never refused: another harness, another base, an older contract, another model, no real evidence', async () => {
  lab.put({ kind: 'agent', id: 'architect', role: 'architect', version: 4, status: 'approved', bytes: agentPackage('architect', 'architect', 4, { contract: 1, base: { version: 1, print: 'ffffff' }, evidence: { real: false, dev: { passed: 1, of: 2 }, model: 'claude-haiku-5-5', effort: 'low' } }) }); await sync();
  const r = ok(await take('agent', 'architect', 4)); assert.equal(r.version, 4);
  const pack = ok(await owner.get('/api/owner/agents-inbox')).packs.find((p: any) => p.agent === 'architect' && p.version === 4), all = [...pack.warn, ...pack.missing].join(' | ');
  for (const words of [/อีกชุด/, /ไม่ตรงกับรุ่น 1/, /ข้อตกลงรุ่น 1/, /Claude Haiku/, /ไม่ได้สอบกับ AI จริง/]) assert.match(all, words);
  const row = app.context.db.prepare("SELECT package_sha256, link FROM app_agent_versions WHERE agent = 'architect' AND version = 4").get() as { package_sha256: string; link: string };
  assert.equal(row.package_sha256, sha(lab.shelf.find((e) => e.version === 4)!.bytes), 'the hash of the bytes is kept'); assert.equal(JSON.parse(row.link).base, lab.base);
});

test('the walk: import, into the draft, one press, identityOf changes, back; a test approval only in a test app', async () => {
  lab.put({ kind: 'agent', id: 'lab-architect', role: 'architect', version: 1, status: 'approved', scope: 'test', bytes: agentPackage('lab-architect', 'architect', 1) }); await sync();
  ok(await take('agent', 'lab-architect', 1)); assert.equal(identityOf(app.context.db, 'architect')!.version, 1, 'import puts nothing in use');
  ok(await owner.put('/api/owner/agents-draft', { agent: 'architect', fill: 'lab-architect', version: 1 }));
  no(await use(), /ทดสอบเท่านั้น/); assert.equal(identityOf(app.context.db, 'architect')!.agent, 'architect');
  process.env.DOTLINE_LAB_LINK_ENV = 'test';
  ok(await use()); const now = identityOf(app.context.db, 'architect')!;
  assert.deepEqual([now.agent, now.version, now.package_sha256], ['lab-architect', 1, sha(lab.shelf.find((e) => e.id === 'lab-architect')!.bytes)]);
  ok(await owner.post('/api/owner/agents-sets/1/use', {})); assert.deepEqual([identityOf(app.context.db, 'architect')!.agent, identityOf(app.context.db, 'architect')!.version], ['architect', 1], 'back to set 1');
  delete process.env.DOTLINE_LAB_LINK_ENV;
});

test('an address that says the package is held to it: import, review, draft and team refuse another one under the same number, and the app\'s own v1 is no Lab version', async () => {
  const mine = sha(lab.shelf.find((e) => e.id === 'lab-architect')!.bytes), other = 'f'.repeat(64), before1 = shelfOf();
  no(await owner.post('/api/owner/lab-link/import', { kind: 'agent', id: 'lab-architect', version: 1, package_sha256: other }), /อีกชุดหนึ่ง/); assert.deepEqual(shelfOf(), before1);
  no(await owner.get(`/api/owner/lab-link/version?kind=agent&id=lab-architect&version=1&package=${other}`), /อีกชุดหนึ่ง/); ok(await owner.get(`/api/owner/lab-link/version?kind=agent&id=lab-architect&version=1&package=${mine}`)); ok(await owner.get('/api/owner/lab-link/version?kind=agent&id=lab-architect&version=1'));
  no(await owner.put('/api/owner/agents-draft', { agent: 'architect', fill: 'lab-architect', version: 1, package_sha256: other }), /อีกชุดหนึ่ง/); no(await owner.put('/api/owner/agents-team', { op: 'fill', id: 'nowhere', agent: 'lab-architect', version: 1, package_sha256: other }), /อีกชุดหนึ่ง/);
  assert.equal(ok(await owner.get('/api/owner/agents')).draft, null, 'a refusal leaves no draft');
  ok(await owner.put('/api/owner/agents-draft', { agent: 'architect', fill: 'lab-architect', version: 1, package_sha256: mine })); ok(await owner.post('/api/owner/agents-draft/drop', {}));
  lab.put({ kind: 'agent', id: 'judge', role: 'judge', version: 1, status: 'approved', bytes: agentPackage('judge', 'judge', 1) }); await sync();
  const judge = ok(await owner.get('/api/owner/lab-link')).roles.find((r: any) => r.role === 'judge'); assert.equal(judge.lab.find((v: any) => v.version === 1).here, 'app'); no(await take('agent', 'judge', 1), /./);
});

test('withdrawn: said beside the version, no new activation, the one at work goes on', async () => {
  process.env.DOTLINE_LAB_LINK_ENV = 'test';
  const sets = ok(await owner.get('/api/owner/agents')).sets, withLab = sets.find((s: any) => s.changes.some((c: string) => /lab-architect/.test(c)));
  ok(await owner.post(`/api/owner/agents-sets/${withLab.version}/use`, {})); assert.equal(identityOf(app.context.db, 'architect')!.agent, 'lab-architect');
  lab.shelf.find((e) => e.id === 'lab-architect')!.status = 'withdrawn'; await sync();
  const arch = ok(await owner.get('/api/owner/lab-link')).roles.find((r: any) => r.role === 'architect');
  assert.equal(arch.installed.find((v: any) => v.agent === 'lab-architect').withdrawn, true); assert.equal(identityOf(app.context.db, 'architect')!.agent, 'lab-architect', 'the one at work goes on');
  ok(await owner.post('/api/owner/agents-sets/1/use', {}));
  no(await owner.post(`/api/owner/agents-sets/${withLab.version}/use`, {}), /Lab ถอน/);
  no(await take('agent', 'lab-architect', 1), /ถอน/);
  delete process.env.DOTLINE_LAB_LINK_ENV;
});

test('a team: every seat it trained comes through the same reader, and the whole team is laid into the draft as one', async () => {
  const asker = lab.put({ kind: 'agent', id: 'lab-asker', role: 'slot:ask', version: 1, status: 'approved', bytes: agentPackage('lab-asker', 'slot:ask', 1) });
  const arch = lab.put({ kind: 'agent', id: 'architect', role: 'architect', version: 5, status: 'approved', bytes: agentPackage('architect', 'architect', 5) });
  lab.put({ kind: 'team', id: 'team-architect', role: null, version: 2, status: 'approved', bytes: teamPackage('team-architect', 2, [{ role: 'architect', agent: 'architect', version: 5, source: 'lab', package_sha256: sha(arch.bytes) }, { role: 'slot:ask', agent: 'lab-asker', version: 1, source: 'lab', package_sha256: sha(asker.bytes) }, { role: 'slot:check', empty: true }]) });
  lab.put({ kind: 'team', id: 'team-wrong', role: null, version: 1, status: 'approved', bytes: teamPackage('team-wrong', 1, [{ role: 'architect', agent: 'architect', version: 5, source: 'lab', package_sha256: sha('not these bytes') }]) });
  lab.put({ kind: 'team', id: 'team-code', role: null, version: 1, status: 'approved', bytes: teamPackage('team-code', 1, [{ role: 'architect', agent: 'architect', version: 1, source: 'code', print: printOf(withCode('architect')) }], harnessHere()) });
  await sync();
  no(await take('team', 'team-wrong', 1), /ไม่ตรงกับที่ทีม team-wrong/);
  const r = ok(await take('team', 'team-architect', 2)); assert.deepEqual(r.seats.map((s: any) => [s.role, s.agent, s.version]), [['architect', 'architect', 5], ['slot:ask', 'lab-asker', 1]]);
  const { draft } = ok(await owner.get('/api/owner/agents')); assert.equal(draft.changes.length, 2, 'one draft holds the whole team'); assert.equal(identityOf(app.context.db, 'architect')!.version, 1, 'nothing in use yet');
  ok(await use()); assert.equal(identityOf(app.context.db, 'architect')!.version, 5); assert.equal(identityOf(app.context.db, 'slot:ask')!.agent, 'lab-asker');
  assert.equal(app.context.db.prepare("SELECT package_sha256 FROM app_agent_teams WHERE team = 'team-architect'").get()!.package_sha256, sha(lab.shelf.find((e) => e.id === 'team-architect')!.bytes));
  assert.deepEqual(ok(await take('team', 'team-code', 1)).warn, [], 'a seat of the code with the print of this app, and this harness: nothing to say');
});
test('a team that is the one in use already says so, and leaves no draft', async () => {
  ok(await owner.post('/api/owner/agents-draft/drop', {})); const r = ok(await take('team', 'team-architect', 2));
  assert.match(r.words, /เหมือนชุดที่ใช้อยู่/); assert.equal(ok(await owner.get('/api/owner/agents')).draft, null);
});

test('real evidence of Lab for the same bytes is said with its numbers and its place, the tick stays; other bytes and simulated runs never count', async () => {
  const REAL = { real: true, passed: 1, of: 1, model: 'claude-sonnet-5-6' }, db = app.context.db;
  const mine = lab.put({ kind: 'agent', id: 'proved-architect', role: 'architect', version: 1, status: 'approved', bytes: agentPackage('proved-architect', 'architect', 1), evidence: REAL });
  lab.put({ kind: 'team', id: 'team-proved', role: null, version: 3, status: 'approved', bytes: teamPackage('team-proved', 3, [{ role: 'architect', agent: 'proved-architect', version: 1, source: 'lab', package_sha256: sha(mine.bytes) }]), evidence: { ...REAL, passed: 5, of: 5 } });
  await sync(); ok(await take('team', 'team-proved', 3));
  const look = async () => { const page = ok(await owner.get('/api/owner/agents')), c = page.draft.changes.find((x: any) => x.agent === 'architect'), n = page.rows.flatMap((r: any) => r.nodes).find((x: any) => x.agent === 'architect'), refused = await owner.post('/api/owner/agents-draft/use', { seen: page.draft.print }); return { c, n, refused }; };
  // the same bytes: the team's numbers and the agent's own, and the press still wants its tick
  const same = await look(); assert.deepEqual(same.c.lab.of, [{ kind: 'team', version: 3, right: 5, of: 5 }, { kind: 'agent', version: 1, right: 1, of: 1 }]);
  assert.deepEqual([same.c.unexamined, same.c.lab.old, same.n.proof.score], [true, false, null]); assert.deepEqual(same.n.proof.lab, same.c.lab, 'the map says the same');
  no(same.refused, /สอบใน Lab ด้วย AI จริง 5\/5 \(ทีมรุ่น 3\) · 1\/1 \(agent รุ่น 1\) แต่ยังไม่มีผลสอบในแอปนี้/); assert.doesNotMatch(same.refused.data.error, /ยังไม่มีผลสอบกับ AI จริง/);
  // a list that is not of the last try is old, and said so
  db.prepare("UPDATE lab_link SET state = 'unreachable'").run(); const old = await look(); assert.equal(old.c.lab.old, true); no(old.refused, /ข้อมูลเก่า/); await sync();
  // other bytes than those on the shelf
  const put = db.prepare("UPDATE lab_link_versions SET package_sha256 = ?, evidence = ? WHERE id IN ('proved-architect', 'team-proved')"); put.run(sha('other bytes'), JSON.stringify(REAL));
  const other = await look(); assert.equal(other.c.lab, null); assert.equal(other.n.proof.lab, null); no(other.refused, /ยังไม่มีผลสอบกับ AI จริง/);
  // the same bytes, answered by a stand-in
  db.prepare("DELETE FROM lab_link_versions WHERE id IN ('proved-architect', 'team-proved')").run(); for (const e of lab.shelf.filter((x) => /proved/.test(x.id))) e.evidence = { ...REAL, real: false }; await sync();
  const made = await look(); assert.equal(made.c.lab, null); no(made.refused, /ยังไม่มีผลสอบกับ AI จริง/);
  ok(await owner.post('/api/owner/agents-draft/drop', {}));
});

test('with Lab closed the page says so, keeps what Lab said as old, and the app works on', async () => {
  await lab.stop();
  const page = ok(await owner.post('/api/owner/lab-link/sync', {})); assert.equal(page.link.state, 'unreachable'); assert.equal(page.link.catalog.current, false); assert.ok(page.roles.find((r: any) => r.role === 'architect').lab.length);
  ok(await owner.get('/api/owner/agents')); assert.ok(identityOf(app.context.db, 'architect'));
  no(await take('agent', 'architect', 2), /ติดต่อ Lab|Lab อาจปิด/);
  assert.equal(ok(await owner.post('/api/owner/lab-link/forget', {})).link.hasToken, false);
});
