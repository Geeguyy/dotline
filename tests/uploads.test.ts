// A file given with a form: what it is is read off its bytes, it goes into one job of one person, and it stays as it came whatever is made of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, test } from 'node:test';
import { clean, kindOf, putInJob, receive, uploadFor, uploadPath } from '../server/uploads.ts';
import { frames, localApp, NO_BOX, PROJECT } from './fakes/local.ts';

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(200, 1)]);
let x: Awaited<ReturnType<typeof localApp>>;
const people = (name: string) => (x.db.prepare('SELECT id FROM users WHERE username = ?').get(name) as { id: number }).id;
const give = (bytes: Buffer | Readable, more: object = {}) => receive(x.app.context, { project: PROJECT, user: people('staff'), field: 'photo', name: 'แจกัน.png', accept: 'image', ...more }, Buffer.isBuffer(bytes) ? Readable.from([bytes]) : bytes);
before(async () => { x = await localApp({ scripts: [{ ...frames(), in: { photo: 'image' }, args: ['--out', '{out}', '--part', '{part}', '--from', '{from}', '--to', '{to}', '--file', '{part}.txt', '{file.photo}'] }, { id: 'join', name: 'ต่อ', about: 'ต่อ', file: 'join.sh', runner: 'sh', args: ['{work}', '{out}'], out: { file: 'clip.txt', kind: 'file' } }] }); });
after(async () => { await x.stop(); });

test('what a file is, is read off its first bytes', () => {
  const b = (s: string) => Buffer.from(s, 'latin1');
  for (const [head, kind] of [[b('\xff\xd8\xff\xe0abcd'), 'jpg'], [PNG, 'png'], [b('RIFF1234WEBPVP8 '), 'webp'], [b('RIFF1234WAVEfmt '), 'wav'], [b('ID3\x03abcd'), 'mp3'], [b('\xff\xfb\x90\x00abcd'), 'mp3'], [b('\0\0\0\x20ftypisom0000'), 'mp4'], [b('\0\0\0\x14ftypqt  0000'), 'mov'], [Buffer.from('\ufeffชื่อ,ราคา\nแจกัน,100\n'), 'csv'],
    [b('RIFF1234AVI abcd'), null], [b('<html>,</html>'), null], [b('#!/bin/sh,\nrm'), null], [b('%PDF-1.7,abc'), null], [b('\x7fELF\0\0,,'), null], [Buffer.from('ไม่มีตาราง'), null], [b('\0\0\0\x18ftypheic0000'), null]] as [Buffer, string | null][]) assert.equal(kindOf(head), kind, head.toString('latin1'));
});
test('a file of another kind, an empty one and one that is too large leave nothing behind; its name is only words', async () => {
  const dir = path.join(x.app.context.config.dataDir, 'uploads');
  await assert.rejects(give(Buffer.from('<script>alert(1)</script>')), /ช่องนี้รับภาพ/);
  await assert.rejects(give(Buffer.from('a,b\n1,2')), /เป็น csv/);
  await assert.rejects(give(Buffer.alloc(0)), /ไฟล์ว่าง/);
  // 'ชื่อ,ราคา' as an old Thai Excel writes it: refused with the reason and the way out, not as "no table"
  await assert.rejects(give(Buffer.from([0xaa, 0xd7, 0xe8, 0xcd, 0x2c, 0xc3, 0xd2, 0xa4, 0xd2, 0x0a, 0x31, 0x2c, 0x32, 0x0a]), { accept: 'table' }), /windows-874.*CSV UTF-8/);
  await assert.rejects(give(Buffer.from([0xff, 0xfe, 0x81, 0x90, 0x2c, 0x01]), { accept: 'table' }), /ไม่ใช่ชนิดนั้น/);
  await assert.rejects(give(Readable.from((function* () { yield PNG; for (let i = 0; i < 11; i++) yield Buffer.alloc(1024 * 1024, 1); })())), /ใหญ่เกิน 10 MB/);
  await assert.rejects(give(new Readable({ read() { this.push(PNG); this.destroy(new Error('the line was cut')); } })), /cut/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await give(PNG, { name: '../../<b>แจกัน "1".exe' })).name, 'bแจกัน 1.png');
});
test('it goes into one job, of the person who sent it, in the field it was sent for; what went into none goes away after a day', async () => {
  const { id } = await give(PNG), who = { project: PROJECT, user: people('staff'), field: 'photo' };
  for (const other of [{ user: people('builder') }, { field: 'logo' }, { project: 'other' }]) assert.throws(() => uploadFor(x.db, { ...who, ...other }, id), /ไม่พบไฟล์/);
  assert.equal(uploadFor(x.db, who, id).kind, 'png');
  assert.throws(() => uploadPath(x.app.context.config, '../dotline.db'), /ไม่พบ/);
  const job = await x.send(); await x.settle();
  putInJob(x.db, id, job);
  assert.throws(() => uploadFor(x.db, who, id), /ใช้กับงานอื่น/);
  assert.throws(() => putInJob(x.db, id, job), /ใช้กับงานอื่น/);
  const lost = (await give(PNG)).id;
  clean(x.app.context, Date.now() + 2 * 86_400_000);
  assert.deepEqual([fs.existsSync(uploadPath(x.app.context.config, lost)), fs.existsSync(uploadPath(x.app.context.config, id))], [false, true]);
});
test('inputUntouched: a script gets a copy; the file that was given and the folder of the project are the same bytes afterwards, and a copy somebody changed is not used', { skip: NO_BOX }, async () => {
  const { id } = await give(PNG), local = path.join(x.at, PROJECT, 'local'), was = fs.readdirSync(local).map((f) => fs.readFileSync(path.join(local, f), 'latin1')).join();
  const job = await x.send(); await x.settle();
  assert.match(x.state(job).error!, /ยังไม่มีไฟล์/, 'the job has none yet');
  putInJob(x.db, id, job);
  const { goOnJob } = await import('../server/local/person.ts');
  goOnJob(x.app.context, null, job); await x.settle();
  assert.equal(x.state(job).state, 'waiting', x.state(job).error ?? '');
  assert.deepEqual(fs.readFileSync(uploadPath(x.app.context.config, id)), PNG);
  assert.equal(fs.readdirSync(local).map((f) => fs.readFileSync(path.join(local, f), 'latin1')).join(), was);
  const { givenTo } = await import('../server/uploads.ts'), { entriesOf } = await import('../server/local/allow.ts'), dir = path.join(x.app.context.config.dataDir, 'work', job, 'in');
  fs.appendFileSync(path.join(dir, 'photo.png'), 'x');
  await assert.rejects(givenTo(x.app.context, job, entriesOf(x.project()).entries[0].entry!, dir), /ไม่ตรงกับตอนที่ส่งมา/);
});
