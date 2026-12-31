// Seven points found by a second look at the company walls, each as one test. All data is made up.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { seedProjects } from '../server/access.ts';
import { isThaiSentence, projectOf, startTestApp } from './helpers.ts';

const NO_AI = { claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' };
type App = Awaited<ReturnType<typeof startTestApp>>;
let app: App;
before(async () => { app = await startTestApp(NO_AI); });
after(async () => { await app.stop(); });
const idOf = (username: string, a: App = app) => (a.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id;

test('a temporary password: never for oneself, and never from a session that came in without a password', async () => {
  const admin = await app.login('admin');
  const self = await admin.post(`/api/admin/people/${idOf('admin')}/temp-password`);
  assert.equal(self.status, 409);
  assert.ok(isThaiSentence(self.data.error) && !self.data.tempPassword);
  assert.equal((await admin.get('/api/me')).data.mustChangePassword, false, 'the admin\'s own account is as before');
  const trial = await startTestApp({ ...NO_AI, trialLogin: true });
  try {
    const c = trial.anonymous();
    assert.equal((await c.post('/api/login/trial', { username: 'admin' })).data.trial, true, 'the page knows, and says why the button is not there');
    for (const who of ['admin', 'staff']) {
      const r = await c.post(`/api/admin/people/${idOf(who, trial)}/temp-password`);
      assert.equal(r.status, 403, who);
      assert.ok(isThaiSentence(r.data.error) && !r.data.tempPassword);
    }
    assert.equal((await (await trial.login('admin')).post(`/api/admin/people/${idOf('staff', trial)}/temp-password`)).status, 200, 'with a password it works');
  } finally { await trial.stop(); }
});

test('demote, then promote: the answer names the projects the admin has to give again', async () => {
  const admin = await app.login('admin');
  const id = idOf('builder2');
  const owned = app.context.db.prepare('SELECT id FROM projects WHERE owner_id = ?').all(id) as { id: string }[];
  for (const p of owned) await admin.post(`/api/admin/projects/${p.id}/members/${id}/remove`, { newOwner: idOf('builder') });
  await admin.post('/api/admin/projects/customer-reply/members', { userId: id, role: 'builder' });
  const down = await admin.post(`/api/admin/people/${id}/role`, { role: 'user' });
  assert.equal(down.status, 200, JSON.stringify(down.data));
  assert.deepEqual(down.data.stopped, ['ตอบลูกค้าตามนโยบาย']);
  const up = await admin.post(`/api/admin/people/${id}/role`, { role: 'builder' });
  assert.deepEqual(up.data.giveAgain, ['ตอบลูกค้าตามนโยบาย']);
  assert.match(up.data.note, /ต้องมอบโปรเจกต์ให้อีกครั้ง/);
  assert.equal((await (await app.login('builder2')).in('customer-reply').get('/api/evals')).status, 403, 'still a user there, as the answer says');
});

test('an admin of a company with no project yet opens AI settings, MCP keys and Brain; a user still does not', async () => {
  const empty = await startTestApp(NO_AI);
  try {
    const db = empty.context.db;
    db.exec("DELETE FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE company_id = 'clinic')");
    db.exec("DELETE FROM live_versions WHERE project IN (SELECT id FROM projects WHERE company_id = 'clinic')");
    db.exec("DELETE FROM projects WHERE company_id = 'clinic'");
    const admin = await empty.login('clinic-admin');
    assert.deepEqual((await admin.get('/api/me')).data.projects, []);
    for (const page of ['/api/ai/settings', '/api/ai/options', '/api/mcp-keys', '/api/projects']) {
      const r = await admin.get(page);
      assert.equal(r.status, 200, `${page} ${JSON.stringify(r.data)}`);
    }
    assert.equal((await admin.put('/api/ai/settings', { allowed: ['claude'] })).status, 200);
    assert.equal((await admin.post('/api/mcp-keys', { userId: idOf('clinic-admin', empty), label: 'เครื่องทำงาน' })).status, 200);
    assert.equal((await admin.get('/api/jobs')).status, 404, 'a project\'s page still needs a project');
    for (const page of ['/api/ai/settings', '/api/mcp-keys']) assert.equal((await (await empty.login('clinic-staff')).get(page)).status, 403, page);
  } finally { await empty.stop(); }
});

test('a project whose owner is not in its company is not given to someone else: it stays closed, and the start says why', () => {
  const db = app.context.db;
  const project = { ...projectOf(app), members: {} };
  const said: string[] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => { said.push(a.join(' ')); };
  try {
    seedProjects(db, [{ ...project, id: 'nobody', owner: 'somebody-else' }, { ...project, id: 'other-company', owner: 'clinic-builder' }, { ...project, id: 'fine', owner: 'builder' }]);
  } finally { console.error = real; }
  assert.deepEqual((db.prepare("SELECT id FROM projects WHERE id IN ('nobody', 'other-company', 'fine')").all() as any[]).map((r) => r.id), ['fine']);
  assert.equal(said.length, 2);
  assert.ok(said[0].includes('nobody') && said[0].includes('somebody-else') && isThaiSentence(said[0]));
  db.exec("DELETE FROM project_members WHERE project_id = 'fine'");
  db.exec("DELETE FROM projects WHERE id = 'fine'");
});
