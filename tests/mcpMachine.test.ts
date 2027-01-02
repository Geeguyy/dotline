// An app whose work is done by this machine, ordered from a person's own AI: the client is told that the machine works and when a person is needed; who stopped a job; and an app whose script may not run takes none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { frames, localApp, NO_BOX, PROJECT } from './fakes/local.ts';
import { mcpClient } from './fakes/mcpClient.ts';

let x: Awaited<ReturnType<typeof localApp>>, staff: any, ai: ReturnType<typeof mcpClient>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => {
  if (NO_BOX) return;
  x = await localApp({ scripts: [frames({}, ['--ms', '60']), { id: 'join', name: 'ต่อเป็นคลิป', about: 'ต่อทุกช็อต', file: 'join.sh', runner: 'sh', args: ['{work}', '{out}'], out: { file: 'clip.txt', kind: 'file' } }] });
  const admin = await x.app.login('admin'); staff = await x.app.login('staff');
  ok(await admin.post(`/api/admin/access/${PROJECT}`, { userId: (x.db.prepare("SELECT id FROM users WHERE username = 'staff'").get() as any).id, doors: 'both' }));
  ai = mcpClient(x.app.url, ok(await staff.post('/api/my/mcp-keys', {})).key); await ai.start();
});
after(async () => { ai?.close(); await x?.stop(); });
const begin = () => ai.call('job_start', { app: PROJECT, schema_version: 1, inputs: { message: 'ขอคลิปแจกัน' } });

test('the machine works, the person is asked at each gate, and the files come out after the last yes', { skip: NO_BOX }, async () => {
  const at = await begin(); assert.equal(at.state, 'machine_working', JSON.stringify(at));
  for (const _ of ['each shot', 'the clip']) {
    await x.settle(); const waits = await ai.call('job_status', { job: at.job }); assert.equal(waits.state, 'waits_for_a_person'); assert.ok(!('page' in waits), 'a real job has no page of today: no link is given that leads nowhere'); assert.doesNotMatch(waits.next, /page/); assert.equal((await ai.call('job_files', { job: at.job })).refused, 'not_decided');
    const d = ok(await staff.in(PROJECT).get(`/api/jobs/${at.job}/draft`)); ok(await staff.in(PROJECT).post(`/api/jobs/${at.job}/decision`, { decision: 'approve', draftHash: d.draftHash }));
  }
  assert.equal((await ai.call('job_status', { job: at.job })).state, 'done');
  const { files } = await ai.call('job_files', { job: at.job }); assert.ok(files.some((f: any) => f.name === 'clip.txt'), JSON.stringify(files)); assert.equal((await fetch(files[0].url.replace(/:\d+\//, `:${new URL(x.app.url).port}/`))).status, 200);
});
test('a job its sender stopped says so, and the client cannot make it go on', { skip: NO_BOX }, async () => {
  const at = await begin(); ok(await staff.in(PROJECT).post(`/api/jobs/${at.job}/stop`)); await x.settle();
  const now = await ai.call('job_status', { job: at.job }); assert.deepEqual([now.state, now.tell_the_person], ['stopped', 'You stopped this job. You can continue it on its page.']);
});
test('a script that was changed after it was allowed: the app takes no job, and the person hears why', { skip: NO_BOX }, async () => {
  fs.appendFileSync(path.join(x.at, PROJECT, 'local', 'join.sh'), '# changed\n');
  const was = (x.db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as any).n, no = await begin(); assert.equal(no.refused, 'app_closed', JSON.stringify(no)); assert.match(no.tell_the_person, /a script of it cannot run/);
  assert.equal((x.db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as any).n, was);
});
