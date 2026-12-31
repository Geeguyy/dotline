// The latest app (server/latest.ts): the same code, its own data, one page per topic, and every function that works in the app on 8982.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startApp } from '../server/app.ts';
import { loadConfig, loadLatestConfig, ROOT, seedLatest } from '../server/config.ts';
import { draftHash } from '../server/workflow.ts';
import { Client, sendAndSetLive, settle, startTestApp } from './helpers.ts';

const FILM = { id: 'film', name: 'โปรเจกต์วิดีโอสมมติ', hasWorkflow: false, hasMap: false, has: { video: true } };

let temp: string, app: Awaited<ReturnType<typeof startApp>>;
const as = async (username: string) => { const c = new Client(app.url); assert.equal((await c.post('/api/login/trial', { username })).status, 200); return c; };
before(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-latest-'));
  const place = path.join(temp, 'private');
  fs.mkdirSync(path.join(place, 'film', 'brain'), { recursive: true });
  fs.writeFileSync(path.join(place, 'film', 'project.json'), JSON.stringify({ id: 'film', name: FILM.name, about: 'สมมติ', order: 0, owner: 'builder', members: { builder: 'builder' } }));
  fs.writeFileSync(path.join(place, 'film', 'video.json'), '{}');
  const config = loadLatestConfig({ port: 0, dataDir: path.join(temp, 'data'), privateProjectsDir: place, samples: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  seedLatest(config);
  app = await startApp(config);
});
after(async () => { await app.context.queue.idle(); await new Promise((done) => app.server.close(done)); app.context.db.close(); });

test('the latest app shares nothing it writes with the app on 8982, and starts on recorded answers', () => {
  // nothing said beside where the projects are: a test may not ask for the person's own folder (projectHome.test.ts)
  for (const name of ['DOTLINE_DATA_DIR', 'DOTLINE_PROJECTS_DIR']) delete process.env[name];
  const home = process.env.HOME; process.env.HOME = path.join(temp, 'home'); // a test may not ask for the person's own data either
  const latest = loadLatestConfig({ projectsDir: path.join(temp, 'elsewhere'), samples: true }), normal = loadConfig();
  assert.deepEqual([latest.port, latest.latest, latest.trialLogin, latest.llmMode, latest.recordAnswers], [8983, true, true, 'recorded', false]);
  assert.equal(normal.latest, false);
  for (const dir of ['dataDir', 'localDir'] as const) assert.ok(latest[dir].startsWith(path.join(temp, 'home', 'dotline', 'Data')) && latest[dir] !== normal[dir], dir);
  for (const dir of [latest.dataDir, normal.dataDir, normal.projectsDir]) assert.ok(path.relative(ROOT, dir).startsWith('..'), 'nothing the app writes lies in the folder of the code');
  process.env.HOME = home; assert.throws(() => loadLatestConfig({ projectsDir: path.join(temp, 'elsewhere') }), /a test must not use the real/);
  if (latest.privateProjectsDir) assert.notEqual(latest.privateProjectsDir, normal.privateProjectsDir);
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^data-latest\/$/m);
});

test('starting it again never writes over what was made there', () => {
  const file = path.join(app.context.config.projectsDir, 'customer-reply', 'brain', 'คืนเงิน.md');
  const was = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, 'แก้ในแอปนี้');
  seedLatest(app.context.config);
  assert.equal(fs.readFileSync(file, 'utf8'), 'แก้ในแอปนี้');
  fs.writeFileSync(file, was);
});

test('its session has a name of its own, so the two apps on one computer do not sign each other out', async () => {
  const normal = await startTestApp({ trialLogin: true });
  try {
    const cookie = async (url: string) => (await fetch(`${url}/api/login/trial`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"username":"admin"}' })).headers.get('set-cookie')?.split('=')[0];
    assert.notEqual(await cookie(app.url), await cookie(normal.url));
  } finally { await normal.stop(); }
});

test('what works works here too: a job to the end, a new version tested, sent, set live and taken back, and a new project', async () => {
  const [staff, builder, admin] = [(await as('staff')).in('customer-reply'), (await as('builder')).in('customer-reply'), await as('admin')];
  const me = (await staff.get('/api/me')).data;
  assert.equal(me.latest, true);
  const job = (await staff.post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก', requestId: 'latest-1' })).data;
  await settle(app);
  assert.equal((await staff.get(`/api/jobs/${job.id}`)).data.state, 'waiting');
  const read = (await staff.get(`/api/jobs/${job.id}/draft`)).data.draft;
  assert.equal((await staff.post(`/api/jobs/${job.id}/decision`, { decision: 'approve', draftHash: draftHash(read) })).status, 200);
  assert.equal((await builder.post('/api/evals', { version: 'v3' })).status, 200);
  const live = await sendAndSetLive(builder, admin, 'v3');
  assert.equal(live.status, 200, JSON.stringify(live.data));
  assert.equal((await admin.in('customer-reply').post('/api/versions/rollback', { reason: 'ลองย้อน', against: 'v3' })).status, 200);
  const owner = (await admin.get('/api/admin/projects')).data.builders[0].id;
  assert.equal((await admin.post('/api/admin/projects', { id: 'made-here', name: 'ทำที่นี่', about: 'ลองสร้าง', ownerId: owner })).status, 200);
  assert.ok(fs.existsSync(path.join(temp, 'data', 'projects', 'made-here', 'project.json')), 'in the Projects folder, not in the second place');
  assert.equal(fs.existsSync(path.join(temp, 'private', 'made-here')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'samples', 'made-here')), false);
});

test('what a project is about is read off the files of its folder, and its file says no kind', async () => {
  const all = (await (await as('builder')).get('/api/me')).data.projects;
 assert.ok(!all.some((p: any) => 'kind' in p));
});

