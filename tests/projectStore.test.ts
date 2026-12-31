// What people write in a project is files of its folder: reading, writing, two writers, putting away and bringing back, who may, and what is refused.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client, isThaiSentence, settle, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, builder: Client, builder2: Client, staff: Client, admin: Client, home: string;
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' });
  [builder, builder2, staff, admin] = await Promise.all([app.login('builder'), app.login('builder2'), app.login('staff'), app.login('admin')]);
  app.context.db.prepare("DELETE FROM project_members WHERE project_id = 'staff-leave' AND user_id = (SELECT id FROM users WHERE username = 'builder2')").run(); // here they are somebody outside it
  home = app.context.config.projectsDir;
});
after(async () => { await app.stop(); });

const at = (id: string) => `/api/project-files/${id}`;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const no = (r: { status: number; data: any }, status: number, said = '') => { assert.equal(r.status, status, `${said} ${JSON.stringify(r.data)}`); assert.ok(isThaiSentence(r.data.error), said); return r.data; };
const put = (file: string, value: unknown, base: string | null = null, who = builder, id = 'staff-leave') => who.put(at(id), { path: file, value, base });
const disk = (id: string, file: string) => path.join(home, id, file);
const revOf = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
const thing = (version: number, more: object = {}) => ({ kind: 'agent', id: 'leave-helper', version, name: 'ผู้ช่วยตอบเรื่องลา', what: 'ตอบตามโน้ต', needs: [], touches: [], notes: [], spec: { role: 'ตอบ' }, ...more });
const V = (n: number) => `things/agent/leave-helper/v${n}.json`;
const log = async (kind: string) => (await admin.get(`/api/admin/log?kind=${kind}`)).data.rows as any[];
const everything = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();

test('a note, a draft, a thing and a request become files that a person can read, and come back as they were', async () => {
  const note = '---\nชนิด: นโยบาย\n---\n# ลาบวช\nได้ 15 วัน\n';
  const kept: [string, unknown][] = [['brain/ลาบวช.md', note], ['draft/flow.json', { steps: [{ id: 's1', name: 'ร่างคำตอบ', who: 'ai' }] }], [V(1), thing(1)], ['requests/rq-1a2b.json', { id: 'rq-1a2b', kind: 'connector', about: 'connector:hr', why: 'อ่านวันลาคงเหลือ', by: 'builder' }]];
  for (const [file, value] of kept) {
    const said = ok(await put(file, value));
    assert.equal(said.rev, revOf(disk('staff-leave', file)), 'the state is of the bytes on the disk');
  }
  assert.equal(fs.readFileSync(disk('staff-leave', 'brain/ลาบวช.md'), 'utf8'), note);
  assert.match(fs.readFileSync(disk('staff-leave', V(1)), 'utf8'), /^\{\n  "formatVersion": 1,\n  "kind": "agent",\n/);
  const { files, has, broken, unknown, writes } = ok(await builder.get(at('staff-leave')));
  for (const [file, value] of kept) assert.deepEqual(files[file].value, typeof value === 'string' ? value : { formatVersion: 1, ...value as object }, file);
  assert.deepEqual([has.things, has.brain, has.workflow, broken, unknown, writes], [true, true, false, [], [], true]);
  assert.deepEqual(everything(path.join(home, 'staff-leave')).filter((f) => f.includes('.tmp-')), [], 'the write is whole or not there');
  const rows = (await log('file')).filter((r) => r.action === 'file.write');
  assert.deepEqual([rows.length, rows.at(-1).actor !== null, rows.some((r) => r.about.includes('โน้ต "ลาบวช"'))], [4, true, true], 'every write is in the log');
});

test('v2 is written once; a second write and a number that was used before are 409; the walk through an example may keep a number for itself, so one may be left out', async () => {
  ok(await put(V(2), thing(2)));
  const was = fs.readFileSync(disk('staff-leave', V(2)));
  for (const base of [null, revOf(disk('staff-leave', V(2)))]) assert.equal(no(await put(V(2), thing(2, { name: 'ทับ' }), base), 409).current.value.name, 'ผู้ช่วยตอบเรื่องลา');
  no(await put('requests/rq-1a2b.json', { id: 'rq-1a2b', why: 'เปลี่ยนใจ' }), 409);
  assert.deepEqual(fs.readFileSync(disk('staff-leave', V(2))), was);
});

test('a stale base is 409 and gives the current; nothing is written', async () => {
  const file = 'draft/brief.json', one = ok(await put(file, { text: 'หนึ่ง' })).rev;
  const two = ok(await put(file, { text: 'สอง' }, one)).rev;
  for (const base of [one, null, 'x']) assert.deepEqual(no(await put(file, { text: 'ช้าไป' }, base), 409).current, { rev: two, value: { formatVersion: 1, text: 'สอง' } });
  fs.writeFileSync(disk('staff-leave', file), '{"text":"แก้ใน Finder"}');
  assert.equal(no(await put(file, { text: 'ช้าไป' }, two), 409).current.value.text, 'แก้ใน Finder');
  no(await builder.put(at('staff-leave'), { path: file, value: { text: 'x' } }), 400, 'no base said');
  fs.renameSync(disk('staff-leave', file), path.join(app.temp, 'brief-away.json'));
  assert.equal(no(await put(file, { text: 'x' }, two), 409).current, null, 'taken away in Finder');
  assert.equal(fs.existsSync(disk('staff-leave', file)), false);
});

test('two people at the same moment: one is kept whole, the other is told; no half file stays', async () => {
  const base = ok(await put('draft/cases.json', { cases: [] })).rev, many = Array.from({ length: 12 }, (_, i) => i);
  const answers = await Promise.all(many.map((i) => put('draft/cases.json', { cases: [{ id: `c${i}`, given: 'ก'.repeat(5000) }] }, base)));
  assert.deepEqual([answers.filter((r) => r.status === 200).length, answers.filter((r) => r.status === 409).length], [1, 11]);
  const versions = await Promise.all(many.map((i) => put(V(3), thing(3, { name: `คนที่ ${i}` }))));
  assert.deepEqual([versions.filter((r) => r.status === 200).length, versions.filter((r) => r.status === 409).length], [1, 11]);
  assert.equal(JSON.parse(fs.readFileSync(disk('staff-leave', V(3)), 'utf8')).name, versions.find((r) => r.status === 200)?.data.value.name);
  assert.deepEqual(everything(path.join(home, 'staff-leave')).filter((f) => f.includes('.tmp-')), []);
});

test('rename changes the name, never the id, and nothing else of project.json', async () => {
  const file = disk('staff-leave', 'project.json'), was = JSON.parse(fs.readFileSync(file, 'utf8')), rev = ok(await builder.get(at('staff-leave'))).files['project.json'].rev;
  const said = ok(await put('project.json', { name: 'วันลาของเรา', about: 'ตอบเรื่องลา', owner: 'staff', members: {}, company: 'clinic', id: 'other' }, rev));
  assert.deepEqual([said.value.name, 'owner' in said.value, 'members' in said.value], ['วันลาของเรา', false, false], 'who is in it is of the database');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...was, name: 'วันลาของเรา', about: 'ตอบเรื่องลา' });
  const me = (await builder.get('/api/me')).data.projects.find((p: any) => p.id === 'staff-leave');
  assert.equal(me.name, 'วันลาของเรา');
  assert.ok((await admin.get('/api/admin/people')).data.some((p: any) => p.projects.some((x: any) => x.id === 'staff-leave' && x.name === 'วันลาของเรา')), 'the database follows');
  no(await put('project.json', { name: ' ', about: 'x' }, said.rev), 400);
});

test('only the known files: no way out of the folder, no hidden name, no page or script, nothing through a link', async () => {
  const outside = path.join(app.temp, 'outside');
  fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'secret.json'), '{"kind":"agent","id":"far","version":1,"name":"ข้างนอก"}'); fs.writeFileSync(path.join(outside, 'x.md'), 'ความลับ');
  const before = everything(app.temp);
  for (const file of ['../x.md', 'brain/../../x.md', 'brain/a/b.md', 'brain/.x.md', 'brain/..md', '/etc/x.md', 'brain/x.html', 'brain/x.md/', 'brain\\x.md', 'brain/a\0.md', 'things/agent/a/v1.js', 'things/agent/A/v1.json', 'things/platform/a/v1.json', 'things/agent/a/v0.json', 'things/agent/../a/v1.json', 'draft/../project.json', 'draft/x.json/..', 'media/x.svg', 'map.json', 'workflows/draft/v9.json', 'recorded/x.json', 'video.json', `brain/${'ก'.repeat(130)}.md`, `brain/${'ก'.repeat(80)}.md`, '', null, 7, ['brain/x.md']]) {
    no(await put(file as string, 'x'), 400, String(file));
    no(await builder.post(`${at('staff-leave')}/remove`, { path: file, base: null }), 400, `remove ${file}`);
  }
  no(await put('demo/usage.json', {}), 400, 'what came with a sample');
  fs.symlinkSync(path.join(outside, 'x.md'), disk('staff-leave', 'brain/ลิงก์.md'));
  fs.mkdirSync(disk('staff-leave', 'things/tool'), { recursive: true });
  fs.symlinkSync(outside, disk('staff-leave', 'things/tool/far'));
  for (const file of ['brain/ลิงก์.md', 'things/tool/far/v1.json']) no(await put(file, file.startsWith('brain') ? 'x' : { ...thing(1), kind: 'tool', id: 'far' }), 409, file);
  const seen = ok(await builder.get(at('staff-leave')));
  assert.deepEqual(seen.broken.map((b: any) => [b.path, /ลิงก์/.test(b.reason)]), [['brain/ลิงก์.md', true], ['things/tool/far', true]]);
  assert.ok(!JSON.stringify(seen).includes('ความลับ') && !JSON.stringify(seen).includes('ข้างนอก'));
  assert.deepEqual(everything(outside), ['secret.json', 'x.md']);
  for (const file of ['brain/ลิงก์.md', 'things/tool/far']) fs.unlinkSync(disk('staff-leave', file));
  fs.rmdirSync(disk('staff-leave', 'things/tool'));
  assert.deepEqual(everything(app.temp), before);
});

test('what is inside must fit: the wrong shape, the wrong place, a newer format, too much, and names that poison are refused in words', async () => {
  const bad: [string, unknown, number][] = [[V(4), thing(5), 400], [V(4), thing(4, { id: 'other' }), 400], [V(4), thing(4, { kind: 'skill' }), 400], [V(4), thing(4, { name: '' }), 400], [V(4), thing(4, { needs: 'policy@1' }), 400], [V(4), thing(4, { formatVersion: 2 }), 400],
    [V(4), 'text', 400], [V(4), [thing(4)], 400], [V(4), null, 400], ['requests/rq-2.json', { id: 'rq-3' }, 400], ['brain/ใหม่.md', { a: 1 }, 400], ['draft/x.json', { a: [{ constructor: 1 }] }, 400], ['brain/ยาว.md', 'x'.repeat(256 * 1024 + 1), 413]];
  for (const [file, value, status] of bad) no(await put(file, value), status, `${file} ${JSON.stringify(value)?.slice(0, 60)}`);
  const raw = await fetch(`${app.url}${at('staff-leave')}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie: builder.cookie }, body: '{"path":"draft/x.json","base":null,"value":{"a":{"__proto__":{"admin":true}}}}' });
  assert.equal(raw.status, 400);
  assert.equal(({} as any).admin, undefined);
  ok(await put('brain/ยาวพอดี.md', 'ก'.repeat(80_000))); // 240 KB: a note is not cut off by the limit of the other requests
  assert.equal(fs.existsSync(disk('staff-leave', V(4))), false);
});

test('one broken thing is listed with its reason, the others load, and it can be put out of the way', async () => {
  const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(disk('staff-leave', file)), { recursive: true }); fs.writeFileSync(disk('staff-leave', file), text); };
  write('things/skill/stray/v1.json', '{\n  "kind": "skill",\n  "id": "stray"{\n}'); write('things/skill/moved/v1.json', '{"kind":"skill","id":"other","version":1,"name":"x"}'); write('things/skill/newer/v1.json', '{"formatVersion":2}');
  write('draft/edit.json', '{"a":{"prototype":1}}'); write('demo/big.json', `{"a":"${'x'.repeat(256 * 1024)}"}`); write('things/robot/r/v1.json', '{}'); write('own-things/a.txt', 'x'); write('brain/page.html', '<script>'); write('.DS_Store', 'x');
  const { files, broken, unknown } = ok(await builder.get(at('staff-leave')));
  const why = Object.fromEntries(broken.map((b: any) => [b.path, b.reason]));
  assert.deepEqual(Object.keys(why).sort(), ['demo/big.json', 'draft/edit.json', 'things/skill/moved/v1.json', 'things/skill/newer/v1.json', 'things/skill/stray/v1.json']);
  assert.match(why['things/skill/stray/v1.json'], /ใกล้บรรทัดที่ 3/); assert.match(why['things/skill/moved/v1.json'], /ไม่ตรงกับที่อยู่/); assert.match(why['things/skill/newer/v1.json'], /รุ่นใหม่กว่า/); assert.match(why['demo/big.json'], /256 KB/);
  assert.deepEqual(unknown, ['brain/page.html', 'own-things/', 'things/robot/r/v1.json']);
  assert.ok(files[V(1)] && files['brain/ลาบวช.md']);
  assert.ok(!JSON.stringify(files).includes('<script>'));
  no(await put('things/skill/newer/v1.json', { kind: 'skill', id: 'newer', version: 1, name: 'x' }), 409, 'made by a newer app: not written');
  const stray = broken.find((b: any) => b.path === 'things/skill/stray/v1.json');
  ok(await builder.post(`${at('staff-leave')}/remove`, { path: stray.path, base: stray.rev }));
  assert.ok(!ok(await builder.get(at('staff-leave'))).broken.some((b: any) => b.path === stray.path));
  for (const file of ['things/skill/moved', 'things/skill/newer', 'things/robot', 'own-things', 'demo', 'draft/edit.json', 'brain/page.html']) fs.rmSync(disk('staff-leave', file), { recursive: true });
});

test('nothing of a folder is sent as script: .js, .html, .svg and links are refused where pictures are sent', async () => {
  fs.mkdirSync(disk('staff-leave', 'media'), { recursive: true });
  for (const name of ['a.js', 'a.html', 'a.svg', 'ok.png']) fs.writeFileSync(disk('staff-leave', `media/${name}`), '<script>');
  fs.symlinkSync(path.join(app.temp, 'outside', 'secret.json'), disk('staff-leave', 'media/link.png'));
  const ask = async (name: string) => { const r = await fetch(`${app.url}/api/files/staff-leave/${name}`, { headers: { cookie: builder.cookie } }); return [r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options')]; };
  assert.deepEqual(await ask('ok.png'), [200, 'image/png', 'nosniff']);
  for (const name of ['a.js', 'a.html', 'a.svg', 'link.png', '../project.json']) assert.equal((await ask(encodeURIComponent(name)))[0], 404, name);
  // the whole folder of pictures as a link to somewhere else: named, and nothing comes through it
  fs.renameSync(disk('staff-leave', 'media'), path.join(app.temp, 'media-away')); fs.symlinkSync(path.join(app.temp, 'media-away'), disk('staff-leave', 'media'));
  assert.equal((await ask('ok.png'))[0], 404);
  const seen = ok(await builder.get(at('staff-leave')));
  assert.deepEqual([seen.broken.map((b: any) => b.path), seen.has.media], [['media'], false]);
  fs.unlinkSync(disk('staff-leave', 'media'));
  const r = await fetch(`${app.url}${at('staff-leave')}`, { headers: { cookie: builder.cookie } });
  assert.deepEqual([r.headers.get('content-type'), r.headers.get('x-content-type-options')], ['application/json; charset=utf-8', 'nosniff']);
});

test('a part goes to Deleted and comes back; its number is not used again meanwhile', async () => {
  const { rev } = ok(await builder.get(at('staff-leave'))).files[V(3)], bytes = fs.readFileSync(disk('staff-leave', V(3)));
  no(await builder.post(`${at('staff-leave')}/remove`, { path: V(3), base: 'old' }), 409);
  const { entry } = ok(await builder.post(`${at('staff-leave')}/remove`, { path: V(3), base: rev }));
  assert.match(entry, /^\d{8}-\d{6}(-\d+)?__staff-leave__part$/);
  const lies = path.join(app.temp, 'Deleted', entry);
  assert.deepEqual(fs.readFileSync(path.join(lies, V(3))), bytes);
  const { at: _, ...note } = JSON.parse(fs.readFileSync(path.join(lies, 'deleted.json'), 'utf8'));
  assert.deepEqual(note, { by: 'builder', company: 'home', project: 'staff-leave', path: V(3) });
  assert.equal(no(await put(V(3), thing(3, { name: 'คนละอย่าง' })), 409).next, 4, '"@3" never means two things');
  const mine = ok(await builder.get('/api/deleted')).entries.find((e: any) => e.entry === entry);
  assert.deepEqual([mine.project, mine.path, /รุ่น 3/.test(mine.name)], ['staff-leave', V(3), true]);
  assert.ok(!ok(await builder2.get('/api/deleted')).entries.length && !ok(await admin.get('/api/deleted')).entries.length);
  no(await builder2.post('/api/deleted/restore', { entry }), 404); no(await admin.post('/api/deleted/restore', { entry }), 404); no(await staff.post('/api/deleted/restore', { entry }), 403);
  fs.writeFileSync(disk('staff-leave', V(3)), 'มาแทน');
  no(await builder.post('/api/deleted/restore', { entry }), 409, 'its place is taken');
  assert.equal(fs.readFileSync(disk('staff-leave', V(3)), 'utf8'), 'มาแทน');
  fs.rmSync(disk('staff-leave', V(3)));
  ok(await builder.post('/api/deleted/restore', { entry }));
  assert.deepEqual([fs.readFileSync(disk('staff-leave', V(3))).equals(bytes), fs.existsSync(lies)], [true, false]);
  for (const file of ['project.json']) no(await builder.post(`${at('staff-leave')}/remove`, { path: file, base: 'x' }), 400);
  const seen = (await log('file')).map((r) => r.action);
  assert.ok(seen.includes('file.remove') && seen.includes('file.restore'));
});

test('who may: a user, the app owner and another company can not write; a user is sent no note, draft or how an agent is told to work; a paused project only its admin reads', async () => {
  const users = ok(await staff.get(at('customer-reply')));
  // of a sample the made-up pieces too, but not how they are told to work; of a project of the company's own not even those
  const more = (all: any) => Object.keys(all.files).filter((f) => !/^(project\.json|things\/(app|release)\/|demo\/)/.test(f));
  assert.deepEqual([more(users).filter((f) => !f.startsWith('things/')), users.writes, users.unknown], [[], false, []]); assert.ok(more(users).length > 10 && more(users).every((f) => !('instructions' in users.files[f].value.spec) && !('steps' in users.files[f].value.spec)));
  const file = path.join(home, 'customer-reply', 'project.json'), was = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(was), sample: undefined })); try { assert.deepEqual(more(ok(await staff.get(at('customer-reply')))), []); } finally { fs.writeFileSync(file, was); }
  no(await put('draft/brief.json', {}, null, staff, 'customer-reply'), 403); no(await put('draft/brief.json', {}, null, admin, 'customer-reply'), 403); no(await put('draft/brief.json', {}, null, builder2, 'customer-reply'), 404);
  const [owner, clinic] = [await app.login('owner'), await app.login('clinic-builder')];
  for (const who of [owner, clinic]) { no(await who.get(at('staff-leave')), 404); no(await put('draft/brief.json', {}, null, who), 404); }
  assert.equal(ok(await admin.get(at('staff-leave'))).writes, false, 'the admin reads, and does not write inside one');
  ok(await admin.post('/api/admin/projects/staff-leave/status', { status: 'archived', reason: 'พัก' }));
  no(await builder.get(at('staff-leave')), 409); no(await put('draft/brief.json', {}), 409);
  assert.equal(ok(await admin.get(at('staff-leave'))).files['project.json'].value.name, 'วันลาของเรา');
  assert.deepEqual(ok(await builder.get('/api/deleted')).entries, []);
  ok(await admin.post('/api/admin/projects/staff-leave/status', { status: 'active' }));
});

test('a workflow owner makes a project of their own: theirs at once, the admin sees it and can pause it; from a sample too', async () => {
  const made = ok(await builder2.post('/api/projects', { name: 'รับสมัครงาน', about: 'ตอบผู้สมัคร' }));
  assert.match(made.id, /^project-[a-z2-9]{5}$/, 'an id that tells nobody how many there are');
  assert.deepEqual(JSON.parse(fs.readFileSync(disk(made.id, 'project.json'), 'utf8')), { formatVersion: 1, name: 'รับสมัครงาน', about: 'ตอบผู้สมัคร', order: 50, company: 'home', owner: 'builder2', members: { builder2: 'builder' }, workflow: 'draft' });
  const mine = (await builder2.get('/api/me')).data.projects.find((p: any) => p.id === made.id);
  assert.deepEqual([mine.owns, mine.paused, mine.has.workflow, mine.has.brain, mine.has.things], [true, false, true, true, false]);
  assert.equal((await builder.get('/api/me')).data.projects.some((p: any) => p.id === made.id), false);
  const row = (await admin.get('/api/admin/projects')).data.projects.find((p: any) => p.id === made.id);
  assert.equal(row.ownerId, (await builder2.get('/api/me')).data.id);
  no(await staff.post('/api/projects', { name: 'x', about: 'x' }), 403); no(await admin.post('/api/projects', { name: 'x', about: 'x' }), 403);
  no(await builder2.post('/api/projects', { id: 'customer-reply', name: 'x', about: 'x' }), 409); no(await builder2.post('/api/projects', { id: '../x', name: 'x', about: 'x' }), 400);
  no(await builder2.post('/api/projects', { id: 'other-from', name: 'x', about: 'x', from: 'clinic-faq' }), 404, 'a sample of another company'); no(await builder2.post('/api/projects', { id: 'other-from', name: 'x', about: 'x', from: '../templates' }), 404);
  ok(await builder2.post('/api/projects', { id: 'reply-again', name: 'ตอบลูกค้าอีกที', about: 'ลองจากตัวอย่าง', from: 'customer-reply', ownerId: 1, company: 'clinic' }));
  assert.deepEqual(fs.readFileSync(disk('reply-again', 'map.json')), fs.readFileSync(disk('customer-reply', 'map.json')));
  const info = JSON.parse(fs.readFileSync(disk('reply-again', 'project.json'), 'utf8'));
  assert.deepEqual([info.owner, info.company, info.members, info.sample], ['builder2', 'home', { builder2: 'builder' }, { id: 'customer-reply', version: 2 }]);
  const job = ok(await builder2.in('reply-again').post('/api/jobs', { message: 'ของยังไม่ถึงเลย ช้ามาก' }));
  await settle(app);
  assert.equal(ok(await builder2.in('reply-again').get(`/api/jobs/${job.id}`)).state, 'waiting', 'it works like the sample');
  assert.equal((await admin.get('/api/admin/projects')).data.create.samples.some((s: any) => s.id === 'customer-reply'), true);
});

test('remove moves the folder, jobs and log stay, the id stays taken; restore brings it back paused', async () => {
  const before = everything(disk('reply-again', '')), url = '/api/admin/projects/reply-again/remove';
  no(await admin.post(url, {}), 400, 'a reason first'); no(await builder2.post(url, { reason: 'x' }), 403); no(await (await app.login('clinic-admin')).post(url, { reason: 'x' }), 404);
  const { entry } = ok(await admin.post(url, { reason: 'ทำซ้ำกับของเดิม' }));
  assert.deepEqual([fs.existsSync(disk('reply-again', '')), everything(path.join(app.temp, 'Deleted', entry)).filter((f) => f !== 'deleted.json')], [false, before]);
  assert.equal(app.context.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE project = 'reply-again'").get()?.n, 1);
  assert.equal((await builder2.get('/api/me')).data.projects.some((p: any) => p.id === 'reply-again'), false);
  no(await builder2.post('/api/projects', { id: 'reply-again', name: 'x', about: 'x' }), 409, 'taken');
  for (const page of ['/api/admin/projects', '/api/admin/people', '/api/admin/log', '/api/admin/usage', '/api/projects']) ok(await admin.get(page));
  assert.ok(!JSON.stringify((await admin.get('/api/admin/people')).data).includes('reply-again'), 'nobody is said to look after it');
  assert.deepEqual(ok(await admin.get('/api/deleted')).entries.map((e: any) => [e.entry, e.project, e.name, e.path]), [[entry, 'reply-again', 'ตอบลูกค้าอีกที', null]]);
  assert.deepEqual(ok(await (await app.login('clinic-admin')).get('/api/deleted')).entries, []);
  no(await (await app.login('clinic-admin')).post('/api/deleted/restore', { entry }), 404); no(await builder2.post('/api/deleted/restore', { entry }), 404);
  fs.mkdirSync(disk('reply-again', ''));
  no(await admin.post('/api/deleted/restore', { entry }), 409, 'somebody put a folder there');
  fs.rmdirSync(disk('reply-again', ''));
  ok(await admin.post('/api/deleted/restore', { entry }));
  assert.deepEqual(everything(disk('reply-again', '')), before, 'as it was, without the note of the app');
  assert.equal((await admin.get('/api/admin/projects')).data.projects.find((p: any) => p.id === 'reply-again').status, 'archived');
  ok(await admin.post('/api/admin/projects/reply-again/status', { status: 'active' }));
  assert.equal((await builder2.in('reply-again').get('/api/jobs')).data.length ?? (await builder2.in('reply-again').get('/api/jobs')).data.jobs.length, 1);
  const seen = (await log('project')).filter((r) => r.target === 'reply-again');
  assert.deepEqual(['project.add', 'project.remove', 'project.restore'].filter((a) => !seen.some((r) => r.action === a)), []);
  assert.match(seen.find((r) => r.action === 'project.remove').about, /ทำซ้ำกับของเดิม/);
});

test('a project of the second place is read and never written or moved; the old app has none of these addresses', async () => {
  const temp = fs.mkdtempSync(path.join(app.temp, 'second-')), second = path.join(temp, 'theirs');
  fs.mkdirSync(path.join(second, 'far-away', 'brain'), { recursive: true });
  fs.writeFileSync(path.join(second, 'far-away', 'project.json'), JSON.stringify({ name: 'อยู่ที่อื่น', about: 'x', owner: 'builder', members: { builder: 'builder' } }));
  fs.writeFileSync(path.join(second, 'far-away', 'brain', 'a.md'), 'ก');
  const other = await startTestApp({ latest: true, privateProjectsDir: second, claudeBin: '/usr/bin/false', codexBin: '/usr/bin/false' }), old = await startTestApp();
  try {
    const [b, a] = [await other.login('builder'), await other.login('admin')], before = everything(temp), seen = ok(await b.get(at('far-away')));
    assert.deepEqual([seen.files['brain/a.md'].value, seen.writes], ['ก', false]);
    no(await b.put(at('far-away'), { path: 'brain/b.md', value: 'x', base: null }), 409); no(await b.post(`${at('far-away')}/remove`, { path: 'brain/a.md', base: seen.files['brain/a.md'].rev }), 409);
    no(await a.post('/api/admin/projects/far-away/remove', { reason: 'x' }), 409);
    assert.deepEqual(everything(temp), before);
    const c = await old.login('admin');
    for (const [method, url] of [['GET', at('customer-reply')], ['PUT', at('customer-reply')], ['POST', '/api/projects'], ['GET', '/api/deleted'], ['POST', '/api/admin/projects/customer-reply/remove']]) no(await c.call(method, url, method === 'GET' ? undefined : {}), 404, url);
  } finally { await other.stop(); await old.stop(); }
});
