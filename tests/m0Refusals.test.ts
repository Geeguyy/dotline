// Who gives a right, and what is open once it was given.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
const people: Record<string, any> = {}, as: Record<string, Client> = {};
/** the person as they are in one project: the project chosen, and what they may do there */
const asPage = (user: any, id?: string) => { const project = user.projects.find((p: any) => p.id === id) ?? user.projects[0]; return { ...user, project: project ?? { id: '', name: 'ยังไม่มีโปรเจกต์', hasWorkflow: false, hasMap: false }, actions: project?.actions ?? [] }; };
const meOf = async (who: string, id?: string) => asPage((await as[who].get('/api/me')).data, id);
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true });
  for (const who of ['staff', 'builder', 'builder2', 'admin', 'owner', 'clinic-staff', 'clinic-builder', 'clinic-admin', 'repair-admin'] as const) { as[who] = await app.login(who); people[who] = await meOf(who); }
});
after(async () => { await app.stop(); });

test('who gives a role and who puts somebody in a project: the admin does, the workflow owner cannot', async () => {
  const id = people.staff.id;
  assert.equal((await as.builder.post('/api/admin/projects/customer-reply/members', { userId: id, role: 'builder' })).status, 403, 'the workflow owner cannot');
  assert.equal((await as.admin.post(`/api/admin/people/${id}/role`, { role: 'builder' })).status, 200);
  assert.ok(!(await meOf('staff')).actions.includes('engineer.read'), 'a builder of the company who only uses this project');
  assert.equal((await as.admin.post('/api/admin/projects/customer-reply/members', { userId: id, role: 'builder' })).status, 200);
  assert.ok((await meOf('staff')).actions.includes('engineer.read'));
  assert.equal((await as.admin.post(`/api/admin/people/${id}/role`, { role: 'admin' })).status, 200);
  assert.ok((await meOf('staff')).companyActions.includes('admin.read'));
  assert.equal((await as.admin.post(`/api/admin/people/${id}/role`, { role: 'owner' })).status, 400, 'but nobody in a company makes an owner of the app');
});
