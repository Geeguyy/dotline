// Which script may run: only one that is named, with words of the form that can do no harm, and only as exactly the content that was allowed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { approvalFor, argsFor, entriesOf, entryOf, inputsFor, printOf, runnerPath, treeOf, whyNotAllowed, type Entry } from '../server/local/allow.ts';
import { approve, endApproval, scriptsPage, scriptText } from '../server/local/approve.ts';
import { closedPlaces, whyOff } from '../server/local/box.ts';
import { frames, PROJECT, localApp } from './fakes/local.ts';

const good = { ...frames(), in: { seconds: 'number', look: { kind: 'word', or: 'plain' }, photo: 'image' }, args: ['--n', '{input.seconds}', '--look={input.look}', '{file.photo}', '{work}', '{out}', '{from}', '{to}', '{part}'] };
const entry = (more: object = {}): { entry: Entry | null; wrong: string | null } => entryOf({ ...good, ...more }, ['render.mjs', 'join.sh']);
test('an entry says everything it uses, or it is refused with the reason', () => {
  assert.equal(entry().wrong, null);
  for (const [more, why] of [
    [{ id: '../x' }, /id/], [{ runner: 'bash' }, /ตัวรัน/], [{ runner: '/bin/sh' }, /ตัวรัน/], [{ file: '../other.mjs' }, /ไม่พบไฟล์/], [{ file: undefined }, /ต้องบอกไฟล์/], [{ runner: 'ffmpeg' }, /ไม่รับ file/], [{ about: '' }, /about/],
    [{ args: ['{message}'] }, /ไม่มีให้ใช้/], [{ args: ['{input.other}'] }, /ไม่มีให้ใช้/], [{ args: ['{input.photo}'] }, /ไม่มีให้ใช้/], [{ args: ['{file.seconds}'] }, /ไม่มีให้ใช้/], [{ args: ['{'] }, /ปีกกา/], [{ in: { q: 'text' } }, /number, word/], [{ in: { look: { kind: 'word', or: 'a b' } }, args: [] }, /ค่าสำรอง/],
    [{ out: {} }, /out/], [{ out: { file: '../x.mp4', kind: 'video' } }, /ชื่อไฟล์/], [{ out: { file: '/x.mp4', kind: 'video' } }, /ชื่อไฟล์/], [{ parts: [{ id: 'a', name: 'ก' }, { id: 'a', name: 'ข' }] }, /ไม่ซ้ำ/], [{ parts: [{ id: 'a', name: 'ก', units: 0 }] }, /units/], [{ timeoutMin: 9999 }, /timeoutMin/],
  ] as [object, RegExp][]) assert.match(entry(more).wrong ?? 'none', why, JSON.stringify(more));
});

test('what was filled in reaches a script only as a number or a word of a-z and 0-9', () => {
  const e = entry().entry!;
  assert.deepEqual(inputsFor(e, { seconds: '12.5' }), { seconds: '12.5', look: 'plain' });
  for (const bad of ['1; rm -rf /', '-5', '$(id)', '../../x', 'สิบ', '1 2', '1\n2']) assert.throws(() => inputsFor(e, { seconds: bad }), /ส่งให้สคริปต์ไม่ได้/, bad);
  for (const bad of ['a b', '--help', 'a/b', 'A', "a'"]) assert.throws(() => inputsFor(e, { seconds: '1', look: bad }), /ส่งให้สคริปต์ไม่ได้/, bad);
  assert.throws(() => inputsFor(e, {}), /ยังว่างอยู่/);
  assert.deepEqual(argsFor(e, { work: '/w', out: '/w/o', from: 3, to: 9, part: 'one', input: { seconds: '1', look: 'warm' }, files: { photo: '/w/in/photo.png' } }), ['--n', '1', '--look=warm', '/w/in/photo.png', '/w', '/w/o', '3', '9', 'one']);
  assert.throws(() => argsFor(e, { work: '', out: '', from: 1, to: 1, part: 'a', input: { seconds: '1', look: 'a' }, files: {} }), /ยังไม่มีไฟล์/);
});

test('one byte of any file, or one word of the entry, is another content; a link makes nothing of the folder run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-allow-')), local = path.join(dir, 'local'), e = entry().entry!;
  fs.mkdirSync(path.join(local, 'parts'), { recursive: true });
  for (const f of ['render.mjs', 'join.sh', 'parts/more.py']) fs.writeFileSync(path.join(local, f), 'a');
  const print = await printOf(e, local);
  fs.writeFileSync(path.join(local, '.DS_Store'), 'x'); fs.mkdirSync(path.join(local, '__pycache__')); fs.writeFileSync(path.join(local, '__pycache__', 'a.pyc'), 'x');
  assert.equal(await printOf(e, local), print, 'what the machine leaves there is not content, and is not copied either');
  fs.writeFileSync(path.join(local, 'parts/more.py'), 'b');
  assert.notEqual(await printOf(e, local), print, 'also a file the script only reads');
  fs.writeFileSync(path.join(local, 'parts/more.py'), 'a');
  assert.equal(await printOf(e, local), print);
  assert.notEqual(await printOf({ ...e, args: [...e.args, 'x'] }, local), print);
  fs.symlinkSync('/etc/hosts', path.join(local, 'link'));
  await assert.rejects(treeOf(local, undefined as never).catch((x) => { throw x; }), /เป็นลิงก์/);
  fs.writeFileSync(path.join(local, 'steps.json'), '{"steps":[]}');
  assert.match(entriesOf({ dir }).wrong!, /เป็นลิงก์/);
});

test('allowed is allowed for this content only: a change ends it, also when it is put back; only what was on the page is allowed', async () => {
  const x = await localApp({ allow: false }), { context } = x.app, me = { id: 1 }, file = path.join(x.at, PROJECT, 'local', 'join.sh');
  try {
    const page = await scriptsPage(context), mine = page.projects.find((p) => p.id === PROJECT)!, sha = (mine.scripts[1] as any).sha;
    assert.deepEqual(mine.scripts.map((s: any) => [s.id, s.allowed, /ยังไม่อนุญาต/.test(s.why)]), [['frames', null, true], ['join', null, true]]);
    assert.match((await scriptText(context, PROJECT, 'join')).text, /^cat /);
    await assert.rejects(approve(context, me, PROJECT, 'join', 'other'), /เปลี่ยนไปหลังจากที่คุณเปิดหน้านี้/);
    await approve(context, me, PROJECT, 'join', sha);
    assert.ok(approvalFor(x.db, PROJECT, 'join', sha));
    const was = fs.readFileSync(file);
    fs.appendFileSync(file, '#');
    assert.equal(((await scriptsPage(context)).projects.find((p) => p.id === PROJECT)!.scripts[1] as any).why, 'สคริปต์เปลี่ยนหลังอนุญาต');
    fs.writeFileSync(file, was);
    assert.equal(approvalFor(x.db, PROJECT, 'join', sha), null);
    await approve(context, me, PROJECT, 'join', sha);
    endApproval(context, PROJECT, 'join');
    assert.match(whyNotAllowed(x.db, PROJECT, 'join'), /ยกเลิก/);
    assert.throws(() => endApproval(context, PROJECT, 'join'), /ไม่ได้รับอนุญาตอยู่แล้ว/);
    assert.equal(whyOff({ localScripts: false }), 'เครื่องนี้ยังไม่เปิดให้รันสคริปต์');
    assert.ok(closedPlaces(context.config).includes(fs.realpathSync(context.config.dataDir)));
  } finally { await x.stop(); }
});

test('a program is taken from the settings of the machine, never from PATH', () => {
  assert.match((runnerPath({ runners: {} }, 'ffmpeg') as { why: string }).why, /ยังไม่ได้บอก/);
  assert.match((runnerPath({ runners: { ffmpeg: 'ffmpeg' } }, 'ffmpeg') as { why: string }).why, /ไม่พบ/);
  assert.deepEqual(runnerPath({ runners: { sh: '/bin/sh' } }, 'sh'), { path: '/bin/sh' });

});
