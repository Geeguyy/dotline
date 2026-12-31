// A project drawn on the pages whose steps run on this machine: what a draft lacks, a file given with the form, a gate on files with one part again, and a gate on a list that goes on only when every row has an answer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { readCsv, writeCsv } from '../server/local/lists.ts';
import { frames, join, localApp, NO_BOX, PROJECT } from './fakes/local.ts';
import type { Client } from './helpers.ts';

const skip = NO_BOX, PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(300, 7)]);
const LIST_SH = 'printf "start,end,words\\n00:01,00:04,\\"hello, there\\"\\n00:09,00:12,the middle\\n00:20,00:30,the end\\n" > "$1/cuts.csv"\n', CUT_SH = 'cp "$1/check/all/list.csv" "$2/cut.txt"\n';
const step = (id: string, name: string, more: object) => ({ id, name, does: '', agent: null, skills: [], tools: [], notes: [], ...more }), machine = (id: string, name: string, script = id) => step(id, name, { who: 'machine', script }), gate = (id: string, name: string, more = {}) => step(id, name, { who: 'person', kind: 'gate', does: 'ดูแสง', to: { who: 'sender' }, ...more });
const FORM = [{ id: 'photo', name: 'ภาพแจกัน', kind: 'file', must: true, accept: ['image/png', 'image/jpeg'] }, { id: 'seconds', name: 'กี่วินาที', kind: 'number', must: true, min: 1, max: 9 }];
let x: Awaited<ReturnType<typeof localApp>>, staff: Client, builder: Client;
const draft = (name: string, value: object) => { const dir = path.join(x.at, PROJECT, 'draft'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(value)); };
const upload = (who: Client, bytes: Buffer, q = 'field=photo&name=vase.png', type = 'application/octet-stream') => fetch(`${x.app.url}/api/uploads?project=${PROJECT}&${q}`, { method: 'POST', headers: { cookie: who.cookie, 'content-type': type }, body: new Uint8Array(bytes) }).then(async (r) => ({ status: r.status, data: await r.json() as any }));
/** puts a version in use and gives its id */
async function use(steps: object[], fields: object[] = FORM, more: object = {}): Promise<string> {
  draft('flow', { formatVersion: 1, steps, ...more }); draft('form', { formatVersion: 1, fields });
  const kept = await builder.post('/api/draft/publish', { why: 'ลองใหม่' }); assert.equal(kept.status, 200, JSON.stringify(kept.data));
  const { writeLive } = await import('../server/versions.ts'); writeLive(x.db, x.project().workflowDir, { version: kept.data.version, setBy: 'เทส', setAt: new Date().toISOString(), previous: null });
  return kept.data.version;
}
const look = async (who: Client, id: string) => ({ job: (await who.get(`/api/jobs/${id}`)).data, draft: (await who.get(`/api/jobs/${id}/draft`)).data, machine: (await who.get(`/api/jobs/${id}/machine`)).data });
before(async () => {
  if (skip) return;
  x = await localApp({ allow: false, scripts: [frames({ in: { photo: 'image', seconds: 'number' } }, ['{file.photo}', '{input.seconds}']), join(), { id: 'list', name: 'หาช่วง', about: 'หาช่วงที่น่าตัด', file: 'list.sh', runner: 'sh', args: ['{out}'], out: { file: 'cuts.csv', kind: 'table' } }, { id: 'cut', name: 'ตัด', about: 'ตัดตามรายการ', file: 'cut.sh', runner: 'sh', args: ['{work}', '{out}'], out: { file: 'cut.txt', kind: 'file' } }] });
  fs.writeFileSync(path.join(x.at, PROJECT, 'local', 'list.sh'), LIST_SH); fs.writeFileSync(path.join(x.at, PROJECT, 'local', 'cut.sh'), CUT_SH);
  await x.allowAll();
  [staff, builder] = [(await x.app.login('staff')).in(PROJECT), (await x.app.login('builder')).in(PROJECT)];
});
after(async () => { if (!skip) await x.stop(); });

test('a draft says what a machine step lacks: its script, a field it needs, a file of the right sort', { skip }, async () => {
  const lacks = async (steps: object[], fields: object[] = FORM) => { draft('flow', { formatVersion: 1, steps }); draft('form', { formatVersion: 1, fields }); return (await builder.get('/api/draft')).data.lacks.map((l: any) => l.words).join(' | '); };
  assert.equal(await lacks([machine('frames', 'ทำภาพ'), gate('look', 'ดู')]), '');
  assert.match(await lacks([machine('a', 'ทำภาพ', '')]), /ยังไม่ได้เลือกสคริปต์/); assert.match(await lacks([machine('a', 'ทำภาพ', 'other')]), /ไม่พบสคริปต์ other/);
  assert.match(await lacks([machine('frames', 'ทำภาพ')], [FORM[1]]), /ต้องใช้ช่อง photo/); assert.match(await lacks([machine('frames', 'ทำภาพ')], [{ ...FORM[0], accept: ['text/csv'] }, FORM[1]]), /คนละชนิด/);
  assert.match(await lacks([machine('frames', 'ทำภาพ')], [{ ...FORM[0], accept: [] }, FORM[1]]), /ยังไม่ได้บอกว่ารับไฟล์ชนิดไหน/); assert.match(await lacks([machine('frames', 'ทำภาพ')], [{ ...FORM[0], must: false }, FORM[1]]), /ฟอร์มให้เว้นได้/);
});

test('gateFile: a file is given with the form, the clip waits for a person, one shot is refused and only that one is made again, and what passes is marked', { skip }, async () => {
  await use([machine('frames', 'ทำภาพ'), gate('look', 'ดูทีละช็อต'), machine('join', 'ต่อ'), gate('approve', 'ดูทั้งคลิป')], FORM, { mark: 'คลิปทดสอบ' });
  for (const [bytes, q, type, status] of [[PNG, 'field=other&name=a.png', undefined, 404], [Buffer.from('<html>'), undefined, undefined, 415], [PNG, undefined, 'application/json', 415], [PNG, undefined, 'multipart/form-data', 415]] as const) assert.equal((await upload(staff, bytes as Buffer, q, type)).status, status, `${q} ${type}`);
  assert.equal((await upload(await x.app.login('clinic-staff'), PNG)).status, 404);
  const large = await upload(staff, Buffer.concat([PNG, Buffer.alloc(30 * 1024 * 1024, 1)])); assert.deepEqual([large.status, large.data.error], [413, 'ไฟล์ใหญ่เกิน 10 MB ที่ช่องนี้รับได้'], 'the words reach the person, though much was still on its way');
  const { id: file } = (await upload(staff, PNG)).data;
  assert.equal((await staff.post('/api/jobs', { app: 'main', input: { seconds: '3' } })).status, 400, 'the file is missing');
  assert.match((await builder.post('/api/jobs', { app: 'main', input: { photo: file, seconds: '3' } })).data.error, /เลือกไฟล์อีกครั้ง/, 'somebody else\'s file');
  const requestId = 'request-0001', sent = await staff.post('/api/jobs', { app: 'main', input: { photo: file, seconds: '3' }, requestId }), id = sent.data.id;
  assert.equal((await staff.post('/api/jobs', { app: 'main', input: { photo: file, seconds: '3' }, requestId })).data.id, id, 'pressed twice');
  assert.match((await staff.post('/api/jobs', { app: 'main', input: { photo: file, seconds: '3' } })).data.error, /ใช้กับงานอื่น/);
  await x.settle();
  const a = await look(staff, id);
  assert.deepEqual([a.job.state, a.job.does, a.job.middle, a.job.machine, a.machine.mark, a.machine.given[0].name, a.machine.machine.looksAt.files.length], ['waiting', 'ดูแสง', true, true, 'คลิปทดสอบ', 'vase.png', 3], a.job.error);
  const again = (body: object, who = staff) => who.post(`/api/jobs/${id}/again`, { part: 'two', reason: 'มืดไป', draftHash: a.draft.draftHash, ...body });
  for (const [body, status] of [[{ reason: '' }, 400], [{ draftHash: 'x' }, 409], [{ part: 'none' }, 404]] as const) assert.equal((await again(body)).status, status);
  assert.equal((await again({}, builder)).status, 403, 'only the one it waits for');
  assert.equal((await again({})).status, 200);
  await x.settle();
  const b = await look(staff, id), c = b.machine.machine.again.compared;
  assert.deepEqual([b.job.state, c.same, c.files.map((f: any) => [f.part, f.same]), b.machine.machine.looksAt.files.map((f: any) => [f.part, f.again])], ['waiting', true, [['one', true], ['three', true]], [['one', false], ['two', true], ['three', false]]]);
  assert.equal((x.db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE job_id = ? AND decision = 'return'").get(id) as any).n, 1);
  assert.equal((await staff.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: b.draft.draftHash })).status, 200);
  await x.settle();
  const d = await look(staff, id); assert.deepEqual([d.job.state, d.job.middle, d.machine.machine.looksAt.files[0].name, d.job.does], ['waiting', false, 'clip.txt', 'ดูแสง'], 'the second gate asks again, though no word has changed');
  assert.equal((await staff.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: d.draft.draftHash })).data.state, 'approved');
});

test('a refusal at the very end goes back for one part, and the round that was over is open again', { skip }, async () => {
  await use([machine('frames', 'ทำภาพ'), machine('join', 'ต่อ'), gate('approve', 'ดูทั้งคลิป')]);
  const { id: file } = (await upload(staff, PNG)).data, { id } = (await staff.post('/api/jobs', { app: 'main', input: { photo: file, seconds: '3' } })).data;
  await x.settle();
  const a = await look(staff, id); assert.deepEqual(a.machine.machine.parts.map((p: any) => p.part), ['one', 'two', 'three']);
  assert.equal((await staff.post(`/api/jobs/${id}/again`, { part: 'three', reason: 'สั่น', draftHash: a.draft.draftHash })).status, 200);
  await x.settle();
  const b = await look(staff, id); assert.deepEqual([b.job.state, b.machine.machine.looksAt.files[0].name, b.machine.machine.again.compared.same], ['waiting', 'clip-2.txt', true], b.job.error);
  assert.equal(new Set((x.db.prepare('SELECT id FROM runs WHERE job_id = ?').all(id) as any[]).map((r) => r.id)).size, 1, 'the same round');
});

test('a rule about the whole answer after a list does what its maker set, also when every row is said no to: nobody is held at the rows', { skip }, async () => {
  await use([machine('list', 'หาช่วง'), gate('check', 'เลือกช่วง', { list: true }), { id: 'whole', name: 'ตรวจคำ', who: 'code', does: '', agent: null, skills: [], tools: [], notes: [], check: [{ rule: 'contains', words: ['hello'] }], onFail: { do: 'person', to: { who: 'sender' } } }, gate('approve', 'ดู')], [FORM[1]]);
  const { id } = (await staff.post('/api/jobs', { app: 'main', input: { seconds: '3' } })).data; await x.settle();
  assert.equal((await staff.post(`/api/jobs/${id}/list`, { rows: [1, 2, 3].map(() => ({ answer: 'no' })) })).status, 200); await x.settle(); const a = await look(staff, id); assert.deepEqual([a.job.state, a.machine.list], ['waiting', null], a.job.error);
});

test('gateList: nothing after it is made before every row has an answer; what was decided is what the next script reads', { skip }, async () => {
  await use([machine('list', 'หาช่วง'), gate('check', 'เลือกช่วง', { list: true }), machine('cut', 'ตัด'), gate('approve', 'ดู')], [FORM[1]]);
  const { id } = (await staff.post('/api/jobs', { app: 'main', input: { seconds: '3' } })).data;
  await x.settle();
  const a = await look(staff, id);
  assert.deepEqual([a.job.state, a.machine.list], ['waiting', { heads: ['start', 'end', 'words'], rows: [['00:01', '00:04', 'hello, there'], ['00:09', '00:12', 'the middle'], ['00:20', '00:30', 'the end']] }], a.job.error);
  const send = (rows: object[], who = staff) => who.post(`/api/jobs/${id}/list`, { rows });
  assert.match((await send([{ answer: 'yes' }, {}, { answer: 'no' }])).data.error, /ยังไม่ได้ตอบอีก 1 แถว/); assert.match((await send([])).data.error, /อีก 3 แถว/);
  assert.match((await send([{ answer: 'yes' }, { answer: 'edit', text: ' ' }, { answer: 'no' }])).data.error, /แถวที่ 2/);
  assert.match((await staff.post(`/api/jobs/${id}/decision`, { decision: 'approve', draftHash: a.draft.draftHash })).data.error, /ตอบให้ครบทุกแถว/);
  assert.equal((await send([{ answer: 'yes' }], builder)).status, 403);
  assert.equal(x.tasks(id).filter((t) => t.step === 'cut').length, 0, 'nothing was made meanwhile');
  assert.equal((await send([{ answer: 'yes' }, { answer: 'edit', text: '=HYPERLINK("x") กลางเรื่อง' }, { answer: 'no' }])).status, 200);
  await x.settle();
  const b = await look(staff, id); assert.equal(b.job.state, 'waiting', b.job.error);
  const cut = readCsv(fs.readFileSync(path.join(x.app.temp, 'data', 'outputs', id, 'cut.txt'), 'utf8'));
  assert.deepEqual(cut, [['start', 'end', 'words', 'answer'], ['00:01', '00:04', 'hello, there', 'yes'], ['00:09', '00:12', '\'=HYPERLINK("x") กลางเรื่อง', 'edit'], ['00:20', '00:30', 'the end', 'no']], 'a cell that begins like a formula is only words');
  assert.equal(b.draft.draft, '00:01 · 00:04 · hello, there\n00:09 · 00:12 · =HYPERLINK("x") กลางเรื่อง');
  assert.deepEqual(readCsv(writeCsv([['a"b', 'c,d'], ['1\n2', '']])), [['a"b', 'c,d'], ['1\n2', '']]);
});

test('a try and a test run no script, and say so', { skip }, async () => {
  await use([machine('frames', 'ทำภาพ'), gate('look', 'ดู')]);
  const { id: photo } = (await upload(builder, PNG)).data, n = x.tasks('').length, all = (x.db.prepare('SELECT COUNT(*) AS n FROM job_tasks').get() as any).n, r = (await builder.post('/api/draft/try', { input: { photo, seconds: '3' } })).data;
  assert.match(r.steps[0].detail, /ยังไม่ได้รันสคริปต์/); assert.match(r.steps[0].output, /3 ส่วน 12 เฟรม/);
  assert.deepEqual([n, (x.db.prepare('SELECT COUNT(*) AS n FROM job_tasks').get() as any).n], [0, all]);
});
