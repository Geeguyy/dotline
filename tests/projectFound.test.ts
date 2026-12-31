// Folders somebody copies in or edits by hand while the app is open: found without a restart, and one that is wrong stops nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { isThaiSentence, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, builder: Client, builder2: Client, staff: Client, admin: Client, theirs: Client, home: string;
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [builder, builder2, staff, admin, theirs] = await Promise.all([app.login('builder'), app.login('builder2'), app.login('staff'), app.login('admin'), app.login('clinic-admin')]);
  home = app.context.config.projectsDir;
});
after(async () => { await app.stop(); });
const mine = async (who: Client) => (await who.get('/api/me')).data.projects as { id: string; paused: boolean; has: Record<string, boolean> }[];
const copy = (from: string, to: string) => fs.cpSync(path.join(home, from), path.join(home, to), { recursive: true });
const write = (id: string, file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(home, id, file)), { recursive: true }); fs.writeFileSync(path.join(home, id, file), text); };
const project = (more: object = {}) => JSON.stringify({ name: 'ลอง', about: 'สมมติ', owner: 'builder', members: { builder: 'builder', staff: 'user' }, ...more });
const left = async (who = admin) => Object.fromEntries((await who.get('/api/admin/projects')).data.folders.map((f: any) => [f.name, f.reason]));
/** every page that lists projects, of every role */
async function allOpen(said: string) {
  for (const [who, pages] of [[staff, ['/api/me', '/api/projects']], [builder, ['/api/me', '/api/projects']],
    [admin, ['/api/me', '/api/projects', '/api/admin/projects', '/api/admin/people', '/api/admin/usage', '/api/admin/log', '/api/admin/reviews', '/api/release-policy']]] as [Client, string[]][]) {
    for (const page of pages) { const r = await who.get(page); assert.equal(r.status, 200, `${said}: ${page} ${JSON.stringify(r.data)}`); }
  }
}

test('a copied folder is found without a restart and waits for the admin; nobody of its own list gets in before', async () => {
  copy('customer-reply', 'shop-two');
  assert.deepEqual((await mine(staff)).filter((p) => p.id === 'shop-two').map((p) => p.paused), [true]);
  assert.equal((await mine(builder2)).some((p) => p.id === 'shop-two'), false);
  const row = (await admin.get('/api/admin/projects')).data.projects.find((p: any) => p.id === 'shop-two');
  assert.equal(row.status, 'archived');
  const log = (await admin.get('/api/admin/log?kind=project')).data.rows.filter((r: any) => r.action === 'project.found');
  assert.deepEqual([log.length, log[0].actor, log[0].target], [1, null, 'shop-two'], 'once, and by nobody');
  assert.equal((await admin.post('/api/admin/projects/shop-two/status', { status: 'active' })).status, 200);
  await allOpen('copied');
});

test('its owner is nobody of the company: listed with the reason, opened by nobody', async () => {
  write('who-is-it', 'project.json', project({ owner: 'somebody' }));
  assert.match((await left())['who-is-it'], /ไม่พบเจ้าของ "somebody"/);
  assert.equal((await mine(builder)).some((p) => p.id === 'who-is-it'), false);
  write('who-is-it', 'project.json', project());
  assert.equal((await left())['who-is-it'], undefined, 'put right by hand, found again');
});

test('a bad name, a broken project.json, formatVersion 2: listed with a reason, every other page answers 200', async () => {
  write('My Shop', 'project.json', project()); write('ร้าน', 'project.json', project()); write('x', 'project.json', project());
  write('stray', 'project.json', `${project()}{`); write('a-list', 'project.json', '[1]'); write('nothing', 'readme.txt', 'x'); write('no-name', 'project.json', '{"about":"x"}');
  write('newer', 'project.json', project({ formatVersion: 2 })); write('odd-people', 'project.json', project({ members: 'ทุกคน' }));
  fs.symlinkSync(path.join(home, 'customer-reply'), path.join(home, 'a-link'));
  fs.writeFileSync(path.join(home, 'just-a-file.json'), '{');
  const said = await left();
  assert.deepEqual(Object.keys(said).sort(), ['My Shop', 'a-link', 'a-list', 'newer', 'no-name', 'nothing', 'odd-people', 'stray', 'x', 'ร้าน'].sort());
  for (const reason of Object.values(said)) assert.ok(isThaiSentence(reason), String(reason));
  assert.match(said['My Shop'], /เปลี่ยนชื่อโฟลเดอร์/); assert.match(said.newer, /รุ่นใหม่กว่า/); assert.match(said['a-link'], /ลิงก์/);
  assert.equal((await mine(builder)).some((p) => p.id in said), false);
  await allOpen('bad folders');
});

test('the admin of another company reads nothing of it', async () => {
  write('theirs', 'project.json', `${JSON.stringify({ company: 'clinic', name: 'x', owner: 'nobody' })}`);
  assert.deepEqual(Object.keys(await left(theirs)), ['theirs']);
  assert.ok(!('theirs' in await left()));
});

test('any file of a project broken by hand: the other projects and the lists go on, and mending it is enough', async () => {
  // a request of that project waits, too: the admin's list of requests reads its files
  const inside = builder.in('shop-two');
  assert.equal((await inside.post('/api/evals', { version: 'v3' })).status, 200);
  assert.equal((await inside.post('/api/reviews', { version: 'v3', note: 'พร้อมใช้' })).status, 200);
  for (const file of ['map.json', 'workflows/draft/flow.json', 'workflows/draft/v2.json', 'workflows/draft/v3.json', 'workflows/draft/live.json', 'evals/draft/cases.json', 'evals/draft/stories.json', 'brain/คืนเงิน.md']) {
    const full = path.join(home, 'shop-two', file), was = fs.readFileSync(full);
    fs.writeFileSync(full, `{${was.toString('utf8')}`);
    await allOpen(file);
    fs.renameSync(full, `${full}.away`);
    await allOpen(`${file} away`);
    fs.rmSync(`${full}.away`); fs.writeFileSync(full, was);
  }
  assert.equal((await mine(builder)).find((p) => p.id === 'shop-two')?.has.workflow, true);
});

test('a project says what it has by the files that are there, and a link to another place is no part of it', async () => {
  const has = Object.fromEntries((await mine(builder)).map((p) => [p.id, p.has]));
  assert.deepEqual([has['customer-reply'].workflow, has['customer-reply'].map, has['customer-reply'].brain, has['customer-reply'].video, has['customer-reply'].media], [true, true, true, false, false]);
  assert.deepEqual([has['staff-leave'].workflow, has['staff-leave'].map, has['staff-leave'].brain], [false, false, true]);
  write('parts', 'project.json', project());
  fs.symlinkSync(path.join(home, 'customer-reply', 'brain'), path.join(home, 'parts', 'brain'));
  await admin.get('/api/me'); await admin.post('/api/admin/projects/parts/status', { status: 'active' });
  const parts = async () => (await mine(builder)).find((p) => p.id === 'parts')?.has;
  assert.deepEqual(await parts(), { workflow: false, made: false, map: false, brain: false, things: false, release: false, draft: false, video: false, demo: false, media: false });
  write('parts', 'things/agent/a-one/v1.json', '{ "kind": "agent"');
  assert.equal((await parts())?.things, false, 'only broken ones');
  write('parts', 'things/agent/a-one/v2.json', '{ "kind": "agent", "id": "a-one", "version": 2, "name": "หนึ่ง" }');
  write('parts', 'media/a.png', 'x'); write('parts', 'demo/usage.json', '{}'); write('parts', 'video.json', '{}');
  assert.deepEqual(await parts(), { workflow: false, made: false, map: false, brain: false, things: true, release: false, draft: false, video: true, demo: true, media: true });
  await allOpen('parts');
});
