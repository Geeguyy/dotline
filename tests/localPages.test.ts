// The addresses of work on this machine: who reaches what, a clip in ranges, and what the pages are told equals the rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { frames, join, localApp, NO_BOX, PROJECT } from './fakes/local.ts';
import type { Client } from './helpers.ts';

const skip = NO_BOX;
let x: Awaited<ReturnType<typeof localApp>>, staff: Client, builder: Client, owner: Client, other: Client, id: string;
before(async () => {
  if (skip) return;
  x = await localApp({ scripts: [frames({}, ['--ms', '220']), join()] });
  [staff, builder, owner, other] = [(await x.app.login('staff')).in(PROJECT), (await x.app.login('builder')).in(PROJECT), await x.app.login('owner'), await x.app.login('clinic-staff')];
  id = await x.send();
});
after(async () => { if (!skip) await x.stop(); });

test('whoever sent it sees how far it is, stops it and lets it go on; what a script wrote is for those who build it', { skip }, async () => {
  await x.until(() => x.tasks(id)[0]?.unit_done >= 1);
  const m = (await staff.get(`/api/jobs/${id}/machine`)).data.machine;
  assert.deepEqual([m.state, m.of, m.canStop, m.now.part, m.now.unit], ['running', 12, true, 'ช็อต 1', 'เฟรม']);
  assert.ok(m.leftMs > 0);
  assert.equal((await staff.post(`/api/jobs/${id}/stop`)).status, 200);
  await x.settle();
  const s = (await staff.get(`/api/jobs/${id}/machine`)).data.machine;
  assert.deepEqual([s.state, s.canStop, s.canGoOn, s.stoppedByPerson], ['stopped', false, true, true]);
  assert.ok(!JSON.stringify(s).includes('"log"') && 'log' in (await builder.get(`/api/jobs/${id}/machine`)).data.machine.steps[0].parts[0]);
  assert.equal((await staff.post(`/api/jobs/${id}/stop`)).status, 409);
  assert.equal((await staff.post(`/api/jobs/${id}/go-on`)).status, 200);
  await x.settle();
  const w = (await staff.get(`/api/jobs/${id}/machine`)).data.machine;
  assert.deepEqual([w.state, w.done, w.looksAt.files.map((f: any) => f.partName), w.parts.length], ['done', 12, ['ช็อต 1', 'ช็อต 2', 'ช็อต 3'], 3]);
});

test('a job held by the machine goes on only when those who build it say so, and they are told', { skip }, async () => {
  const file = path.join(x.at, PROJECT, 'local', 'join.sh'), was = fs.readFileSync(file);
  fs.appendFileSync(file, '# more\n');
  const held = x.put(); await x.settle();
  assert.match(x.state(held).error!, /สคริปต์เปลี่ยนหลังอนุญาต/);
  assert.equal((await staff.post(`/api/jobs/${held}/go-on`)).status, 403);
  const again = await builder.post(`/api/jobs/${held}/go-on`);
  assert.deepEqual([again.status, /ยังทำต่อไม่ได้: สคริปต์เปลี่ยนหลังอนุญาต: ทำภาพ/.test(again.data.error), x.state(held).state], [409, true, 'held'], 'not sent round once more only to be set aside again');
  fs.writeFileSync(file, was); await x.allowAll();
  assert.equal((await builder.post(`/api/jobs/${held}/go-on`)).status, 200);
  await x.settle();
});

test('a file of a job: whole, in ranges, as a download; not for another person, another company or the owner of the app, and no name leads elsewhere', { skip }, async () => {
  const at = `/api/job-files/${id}/one.txt`, ask = (c: Client, url: string, headers = {}) => fetch(x.app.url + url, { headers: { cookie: c.cookie, ...headers } });
  const whole = await ask(staff, at), text = await whole.text();
  assert.deepEqual([whole.status, whole.headers.get('x-content-type-options'), text.split('\n').length], [200, 'nosniff', 5]);
  for (const [range, status, want] of [['bytes=0-4', 206, text.slice(0, 5)], ['bytes=5-', 206, text.slice(5)], ['bytes=-3', 206, text.slice(-3)], [`bytes=${text.length + 5}-`, 416, '']] as const) { const r = await ask(staff, at, { range }); assert.deepEqual([r.status, await r.text()], [status, want], range); }
  x.db.prepare('UPDATE jobs SET mark = ? WHERE id = ?').run('คลิปทดสอบ', id);
  assert.match(decodeURIComponent((await ask(staff, `${at}?save`)).headers.get('content-disposition')!), /attachment; .*คลิปทดสอบ - one\.txt/);
  for (const c of [other, owner]) assert.equal((await ask(c, at)).status, 404);
  assert.equal((await ask(await x.app.login('marketing' as never).catch(() => other), at)).status, 404);
  for (const bad of ['..%2F..%2Fdotline.db', '%2Fetc%2Fhosts', 'none.txt', 'one.txt/more']) assert.equal((await ask(staff, `/api/job-files/${id}/${bad}`)).status, 404, bad);
});

test('only the owner of the app allows a script; what they did is told to the company whose project it is', { skip }, async () => {
  for (const c of [staff, builder, await x.app.login('admin')]) assert.equal((await c.get('/api/owner/scripts')).status, 403);
  const page = (await owner.get('/api/owner/scripts')).data, one = page.projects.find((p: any) => p.id === PROJECT).scripts[0];
  assert.deepEqual([page.off, one.id, Boolean(one.allowed), one.units], [null, 'frames', true, 12]);
  assert.equal((await owner.post(`/api/owner/scripts/${PROJECT}/frames/end`)).status, 200);
  assert.equal((await owner.post(`/api/owner/scripts/${PROJECT}/frames/allow`, { sha: 'other' })).status, 409);
  assert.equal((await owner.post(`/api/owner/scripts/${PROJECT}/frames/allow`, {})).status, 409, 'without saying what was read');
  assert.equal((await owner.post(`/api/owner/scripts/${PROJECT}/frames/allow`, { sha: one.sha })).status, 200);
  assert.match((await owner.get(`/api/owner/scripts/${PROJECT}/frames`)).data.text, /stand-in for a renderer/);
  // every file can be read, also the ones no entry names; nothing outside; and the command is the one that will run
  assert.deepEqual(page.projects.find((p: any) => p.id === PROJECT).files.map((f: any) => f.name), ['join.sh', 'render.mjs', 'steps.json']);
  const file = (name: string, who = owner) => who.get(`/api/owner/script-files/${PROJECT}/${encodeURIComponent(name)}`);
  assert.match((await file('join.sh')).data.text, /^cat /);
  for (const bad of ['../project.json', '/etc/hosts', 'none.sh']) assert.equal((await file(bad)).status, 404, bad);
  assert.equal((await file('join.sh', builder)).status, 403);
  assert.deepEqual(one.command.slice(0, 4), ['node', 'local/render.mjs', '--out', '{out}']);
  // after a change: which file, and which lines of it; a picture changed is said without lines
  const join = path.join(x.at, PROJECT, 'local', 'join.sh'), was = fs.readFileSync(join, 'utf8'), changed = async () => (await owner.get('/api/owner/scripts')).data.projects.find((p: any) => p.id === PROJECT).scripts;
  fs.writeFileSync(join, `${was}curl example.com\n`); fs.writeFileSync(path.join(x.at, PROJECT, 'local', 'more.bin'), Buffer.from([1, 0, 2]));
  for (const s of await changed()) assert.deepEqual(s.changes, { files: [{ name: 'join.sh', how: 'changed', lines: [{ sign: '+', at: 2, text: 'curl example.com' }], more: 0 }, { name: 'more.bin', how: 'new', lines: null, more: 0 }], entry: [] });
  assert.equal((await file('more.bin')).data.text, null);
  fs.writeFileSync(join, was); fs.rmSync(path.join(x.at, PROJECT, 'local', 'more.bin')); await x.allowAll();
  assert.deepEqual((await changed()).map((s: any) => [Boolean(s.allowed), s.changes]), [[true, null], [true, null]]);
  const log = JSON.stringify((await (await x.app.login('admin')).get('/api/admin/log')).data);
  assert.match(log, /เจ้าของแอปเป็นคนกด/);
});
