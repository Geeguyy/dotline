// A set of pictures that has to keep rules (story N3 on the stand-in), and pictures the page draws by itself: what breaks a rule leaves by no way, one is made again alone, and what a person passed comes as one file.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { approve } from '../server/local/approve.ts';
import { readTable } from '../server/csv.ts';
import { NO_BOX } from './fakes/local.ts';
import { png } from './fakes/png.ts';
import { layFiles, sendAndSetLive, startTestApp, useLive, type Client } from './helpers.ts';

const at = (name: string) => ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'].map((d) => path.join(d, name)).find((f) => fs.existsSync(f)), NO = NO_BOX || (at('ffmpeg') && at('ffprobe') ? false : 'no ffmpeg on this machine');
const SET = 'picture-set', ok = (r: any) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, kong: Client, maker: Client, admin: Client, mali: Client;
before(async () => {
  app = await startTestApp({ latest: true, localScripts: true, leastFree: 0, runners: { sh: '/bin/sh', ffmpeg: at('ffmpeg')!, ffprobe: at('ffprobe')! } });
  [kong, maker, admin, mali] = await Promise.all(['marketing', 'builder2', 'admin', 'staff'].map((u) => app.login(u as 'admin')));
});
after(async () => { await app.context.lane.idle(); await app.stop(); });
const settle = async () => { for (let quiet = 0; quiet < 3;) { await new Promise((r) => setTimeout(r, 5)); await app.context.queue.idle(); await app.context.lane.idle(); quiet = app.context.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE state = 'queued'").get()!.n ? 0 : quiet + 1; } };
const bytes = async (who: Client, url: string) => { const r = await fetch(app.url + url, { headers: { cookie: who.cookie } }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; };
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
/** the names in a zip and what is in each, read by the machine's own program */
const unzip = (zip: Buffer) => { const dir = fs.mkdtempSync(path.join(app.temp, 'zip-')), file = path.join(dir, 'a.zip'); fs.writeFileSync(file, zip); execFileSync('/usr/bin/unzip', ['-tqq', file]); const out = path.join(dir, 'out'); execFileSync('/usr/bin/ditto', ['-x', '-k', file, out]); return Object.fromEntries(fs.readdirSync(out).map((f) => [f.normalize('NFC'), fs.readFileSync(path.join(out, f))])); };

test('one of five breaks the kept space: it has no way out, it is made again alone, and only then may the set be passed and leave as one zip', { skip: NO }, async () => {
  const owner = app.context.db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as { id: number }; for (const s of ['make', 'look', 'check']) await approve(app.context, owner, SET, s);
  maker = maker.in(SET); kong = kong.in(SET); ok(await maker.post('/api/draft/test')); const { version } = ok(await maker.post('/api/draft/publish', { why: 'รุ่นแรก' })); useLive(app, version, SET);
  const { id } = ok(await kong.post('/api/jobs', { app: 'main', input: { glaze: 'celadon', side: 'left' } })); await settle();
  let { set } = ok(await kong.get(`/api/jobs/${id}/set`)); assert.deepEqual(set.parts.map((p: any) => [p.part, p.ok]), [['table', true], ['window', false], ['shelf', true], ['corner', true], ['floor', true]]);
  assert.deepEqual(set.parts[1].rules, [{ rule: 'ขนาด', ok: true, said: '1200 × 675' }, { rule: 'ที่ว่างสำหรับข้อความ', ok: false, said: 'มีบางอย่างอยู่ในที่ว่าง' }]); assert.equal(set.asks, 'แจกันใบเดิมทุกภาพ'); assert.equal(set.canTake, false); assert.ok(set.parts.every((p: any) => p.file === null));
  // every way to the picture itself is closed, for the one that keeps the rules too; the small copy is only to be looked at
  for (const p of ['window', 'table']) for (const q of ['', '?save=1']) assert.equal((await bytes(kong, `/api/job-files/${id}/${p}.png${q}`)).status, 409, p + q);
  assert.equal((await bytes(kong, `/api/job-files/${id}/window-look.png`)).status, 200); assert.equal((await bytes(kong, `/api/job-files/${id}/window-look.png?save=1`)).status, 409); assert.equal((await bytes(kong, `/api/job-files/${id}/window.json`)).status, 409); assert.equal((await bytes(maker, `/api/job-files/${id}/window.png?save=1`)).status, 409, 'nor for its maker');
  assert.equal((await bytes(kong, `/api/take/set/${SET}/${id}`)).status, 409);
  const draft = async () => ok(await kong.get(`/api/jobs/${id}/draft`)).draftHash, all = set.parts.map((p: any) => p.part);
  assert.match((await kong.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: await draft(), looked: all })).data.error, /"ริมหน้าต่าง" ผิดกฎ ที่ว่างสำหรับข้อความ/);
  const machine = ok(await kong.get(`/api/jobs/${id}/machine`)).machine; assert.equal(machine.looksAt.step, 'look'); assert.equal(machine.parts.length, 5);
  const was = Object.fromEntries(app.context.db.prepare("SELECT part, step, tree FROM job_tasks WHERE job_id = ? AND part <> 'window'").all(id).map((t: any) => [`${t.step}/${t.part}`, t.tree]));
  ok(await kong.post(`/api/jobs/${id}/again`, { part: 'window', reason: 'กิ่งไม้ล้ำที่ว่าง', draftHash: await draft() })); await settle();
  ({ set } = ok(await kong.get(`/api/jobs/${id}/set`))); assert.deepEqual([set.parts[1].ok, set.parts[1].again], [true, 1]); assert.deepEqual(Object.fromEntries(app.context.db.prepare("SELECT part, step, tree FROM job_tasks WHERE job_id = ? AND part <> 'window'").all(id).map((t: any) => [`${t.step}/${t.part}`, t.tree])), was, 'the others are the ones they were');
  assert.match((await kong.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: await draft(), looked: all.slice(1) })).data.error, /ยังไม่ได้ติ๊กว่า "แจกันใบเดิมทุกภาพ": บนโต๊ะ/);
  assert.equal(ok(await kong.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: await draft(), looked: all })).state, 'approved');
  const zip = await bytes(kong, `/api/take/set/${SET}/${id}`); assert.equal(zip.status, 200); const files = unzip(zip.body); assert.deepEqual(Object.keys(files).sort(), ['01 บนโต๊ะ.png', '02 ริมหน้าต่าง.png', '03 บนชั้น.png', '04 มุมห้อง.png', '05 ข้างประตู.png', 'รายการตรวจ.csv']);
  const table = readTable(files['รายการตรวจ.csv'].toString('utf8')); assert.deepEqual([table[0][2], table[2][2], table[2][3]], ['คนดู: แจกันใบเดิมทุกภาพ', ok(await kong.get('/api/me')).displayName, '1']);
  const now = (await bytes(kong, `/api/job-files/${id}/window-2.png?save=1`)); assert.equal(now.status, 200); assert.equal(sha(now.body), sha(files['02 ริมหน้าต่าง.png'])); assert.equal((await bytes(kong, `/api/job-files/${id}/window.png?save=1`)).status, 409, 'the refused one never leaves');
});

test('three banners drawn by the page: a wrong size stops, one is drawn again alone, the other two are the same bytes', async () => {
  const pim = maker.in(''), made = ok(await pim.post('/api/projects', { name: 'แบนเนอร์ทดสอบ', about: 'สามขนาด', from: 'draft' })).id, mine = pim.in(made), base = { does: '', agent: null, skills: [], tools: [], notes: [] };
  await layFiles(mine, made, { 'draft/flow.json': { steps: [{ ...base, id: 'draw', name: 'วาดแบนเนอร์', who: 'page', kind: 'drawn', template: 'banners', with: { name: 'field:name', line: 'field:line' } }, { ...base, id: 'look', name: 'ดูทุกภาพ', who: 'person', kind: 'gate', to: { who: 'sender' } }] },
    'draft/form.json': { fields: [{ id: 'name', name: 'ชื่อ', kind: 'text', must: true }, { id: 'line', name: 'ข้อความ', kind: 'text', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'แจกัน', input: { name: 'แจกัน', line: 'ลด 10%' }, given: 'แจกัน', expect: 'แนวนอน', off: null }] } });
  assert.deepEqual(ok(await mine.get('/api/draft')).lacks, []); assert.equal(ok(await mine.post('/api/draft/test')).passed, true); ok(await sendAndSetLive(mine, admin, ok(await mine.post('/api/draft/publish', {})).version));
  ok(await admin.post(`/api/admin/projects/${made}/members`, { userId: app.context.db.prepare("SELECT id FROM users WHERE username = 'marketing'").get()!.id, role: 'user' })); const who = kong.in(made);
  const send = async (part: string, b: Buffer, more = '') => ok(await fetch(`${app.url}/api/uploads?project=${made}&field=drawn-${part}&name=${part}.png${more}`, { method: 'POST', headers: { cookie: kong.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(b) }).then(async (r) => ({ status: r.status, data: await r.json() }))).id as string;
  const input = { name: 'แจกัน', line: 'ลด 10%' }; assert.match((await who.post('/api/jobs', { app: 'main', input })).data.error, /วาดภาพในหน้าเว็บก่อนส่ง/);
  const bad = ok(await who.post('/api/jobs', { app: 'main', input: { ...input, 'drawn-square': await send('square', png(1080, 1080, 1)), 'drawn-tall': await send('tall', png(1080, 1920, 2)), 'drawn-wide': await send('wide', png(1200, 401, 3)) } })).id; await settle();
  assert.deepEqual([ok(await who.get(`/api/jobs/${bad}`)).state, ok(await mine.get(`/api/jobs/${bad}`)).error], ['held', 'หยุดที่ขั้น "วาดแบนเนอร์": แนวนอน: ต้องขนาด 1200 × 400 แต่ได้ 1200 × 401']);
  const id = ok(await who.post('/api/jobs', { app: 'main', input: { ...input, 'drawn-square': await send('square', png(1080, 1080, 1)), 'drawn-tall': await send('tall', png(1080, 1920, 2)), 'drawn-wide': await send('wide', png(1200, 400, 3)) } })).id; await settle();
  const m = ok(await who.get(`/api/jobs/${id}/machine`)); assert.deepEqual([m.draws.template, m.machine.parts.map((p: any) => p.name), m.machine.looksAt.files.length], ['banners', ['สี่เหลี่ยมจัตุรัส', 'แนวตั้ง', 'แนวนอน'], 3]);
  const before = [await bytes(kong, `/api/job-files/${id}/square.png`), await bytes(kong, `/api/job-files/${id}/tall.png`)].map((b) => sha(b.body)), { draftHash } = ok(await who.get(`/api/jobs/${id}/draft`));
  assert.equal((await who.post(`/api/jobs/${id}/drawn`, { part: 'wide', upload: await send('wide', png(10, 10, 4), `&job=${id}`), reason: 'ข้อความหาย', draftHash })).status, 409);
  ok(await who.post(`/api/jobs/${id}/drawn`, { part: 'wide', upload: await send('wide', png(1200, 400, 9), `&job=${id}`), reason: 'ข้อความหาย', words: 'ลด 10%', draftHash })); const after = ok(await who.get(`/api/jobs/${id}/machine`)).machine;
  assert.deepEqual([after.again.part, after.again.compared.same, after.looksAt.files.map((f: any) => f.name)], ['wide', true, ['square.png', 'tall.png', 'wide-2.png']]);
  assert.equal(ok(await who.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash })).state, 'approved'); assert.deepEqual([await bytes(kong, `/api/job-files/${id}/square.png?save=1`), await bytes(kong, `/api/job-files/${id}/tall.png?save=1`)].map((b) => sha(b.body)), before);
  assert.equal((await mali.in(made).post(`/api/jobs/${id}/drawn`, { part: 'wide' })).status, 404);
});
