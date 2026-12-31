// A project that is taken out and comes back, and what somebody who is in none of the samples is given of them (GET /api/sample-files).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, builder: Client;
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  builder = await app.login('builder');
});
after(async () => { await app.stop(); });

test('its owner takes a project out that nobody used, and brings it back open; one that runs is the admin\'s, and nobody takes another\'s', async () => {
  const { id } = (await builder.post('/api/projects', { name: 'ลองเฉย ๆ', about: '', from: 'draft' })).data, at = path.join(app.context.config.projectsDir, id);
  assert.equal((await builder.post(`/api/projects/${id}/remove`)).status, 200); assert.equal(fs.existsSync(at), false);
  const away = (await builder.get('/api/deleted')).data.entries.find((e: any) => e.project === id && e.path === null); assert.equal(away.name, 'ลองเฉย ๆ');
  assert.equal((await (await app.login('builder2')).post('/api/deleted/restore', { entry: away.entry })).status, 404);
  assert.equal((await builder.post('/api/deleted/restore', { entry: away.entry })).status, 200); assert.ok(fs.existsSync(at)); assert.equal((await builder.get('/api/me')).data.projects.find((p: any) => p.id === id).paused, false);
  for (const [client, project, status] of [[builder, 'customer-reply', 409], [await app.login('builder2'), id, 404], [await app.login('staff'), id, 403]] as const) assert.equal((await client.post(`/api/projects/${project}/remove`)).status, status, project);
});
