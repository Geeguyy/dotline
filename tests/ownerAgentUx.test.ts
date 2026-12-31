// What the owner's pages of the app's agents read: the list keeps being in use apart from a score; an exam keeps prints of its cases and of its judge and gives no score where the stand-in answered;
// Import lists the parts of a file; and a version no real AI examined goes into use only ticked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { inboxDir } from '../server/appAgents/inbox.ts';
import { quietMeasure } from '../server/appAgents/measure.ts';
import { ROOT } from '../server/config.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; };
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); owner = await app.login('owner'); });
after(async () => { await quietMeasure(); await app.stop(); });

test('the agent\'s page: the version in use with its print, tools and skills none, and whom it may hand work to', async () => {
  const a = ok(await owner.get('/api/owner/agents/architect')), v = a.versions[0];
  assert.deepEqual([v.tools, v.skills, typeof v.print, a.exam], [[], [], 'string', null]);
  assert.deepEqual(a.hands.map((x: any) => x.who), Array(5).fill('Architect ทำเอง'));
  assert.deepEqual(ok(await owner.get('/api/owner/agents/judge')).hands, [], 'only the main agent hands work on');
});

test('scores: an exam keeps the prints of its cases and of its judge; what the stand-in answered is N/A', async () => {
  ok(await owner.post('/api/owner/agents-measure', { agent: 'architect', versions: [1] })); await quietMeasure();
  const page = ok(await owner.get('/api/owner/agents-measure?agent=architect'));
  assert.match(page.run.cases, /^[0-9a-f]{8}$/); assert.equal(page.run.cases, page.prints.cases); assert.equal(page.run.judge, page.prints.judge);
  assert.deepEqual([page.run.real, page.score[0].scored], [false, false]);
  assert.equal(ok(await owner.get('/api/owner/agents/architect')).exam, null, 'no exam of a real AI');
});

test('Import: the parts of a file before anything happens, and the contract beside the one the app holds', async () => {
  const at = path.join(inboxDir(app.context), 'other-contract'); fs.cpSync(path.join(ROOT, 'docs/agent-package', 'architect-2'), at, { recursive: true });
  const file = path.join(at, 'package.json'); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), contract: 4, tools: ['read_project'] })); // a contract the app does not hold (3 is the Architect's own since lab-link gate B)
  const p = ok(await owner.get('/api/owner/agents-inbox')).packs.find((x: any) => x.folder === 'other-contract');
  assert.deepEqual([p.contract, p.wants, p.tools, p.whole], [4, 3, ['read_project'], false]); assert.match(p.wrong.join(' '), /ข้อตกลงรุ่น 4/);
  // orders of contract 1, from before files and made tools: the code still reads their answers, so they are taken with a warning, not refused (made tools, 28 Dec)
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), contract: 1, tools: [] }));
  const old = ok(await owner.get('/api/owner/agents-inbox')).packs.find((x: any) => x.folder === 'other-contract');
  assert.deepEqual([old.contract, old.wants, old.whole, old.wrong], [1, 3, true, []]); assert.match(old.warn.join(' '), /ข้อตกลงรุ่น 1 โค้ดยังอ่านคำตอบแบบนั้นได้/);
  fs.rmSync(at, { recursive: true });
});

test('the map: a version no real AI examined is said in the draft and goes into use only ticked; a slot says what it uses now', async () => {
  const a = ok(await owner.get('/api/owner/agents/architect')), v = a.versions[0];
  ok(await owner.post('/api/owner/agents/architect/versions', { from: 1, parts: { system: `${v.parts.system}\nKeep it short.` }, model: v.modelId, effort: v.effort, seconds: v.limits.seconds, changed: 'สั้นลง' }));
  const map = ok(await owner.put('/api/owner/agents-draft', { agent: 'architect', version: 2 })), node = map.rows.flatMap((r: any) => r.nodes).find((n: any) => n.agent === 'architect');
  assert.deepEqual([node.version, node.using, node.changed, map.draft.changes[0].unexamined], [2, 1, true, true]);
  assert.equal(map.rows[0].nodes.find((n: any) => n.slot === 'ask').using, null);
  const refused = await owner.post('/api/owner/agents-draft/use', { seen: map.draft.print }); assert.equal(refused.status, 409); assert.match(refused.data.error, /ยังไม่มีผลสอบกับ AI จริง/);
  assert.equal(ok(await owner.post('/api/owner/agents-draft/use', { seen: map.draft.print, sure: true })).set.version, 2);
});
