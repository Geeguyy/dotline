// The files a job made: inside its own folder, written whole and once, found by a plain name only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { listOutputs, outputPath, saveOutput } from '../server/outputs.ts';

test('a file is kept under its job, never written over, and no name leads out of the folder', () => {
  const place = { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-out-')) }, job = 'J-2345ABCD', made = saveOutput(place, job, 'ภาพ 1.png', Buffer.from('one'));
  assert.deepEqual(listOutputs(place, job), [made]);
  assert.throws(() => saveOutput(place, job, 'ภาพ 1.png', Buffer.from('two')), /อยู่แล้ว/);
  assert.equal(fs.readFileSync(outputPath(place, job, 'ภาพ 1.png'), 'utf8'), 'one');
  fs.symlinkSync('/etc/hosts', path.join(place.dataDir, 'outputs', job, 'link'));
  for (const bad of ['../x', '/etc/hosts', '.hidden', 'link', 'none.png', '']) assert.throws(() => outputPath(place, job, bad), /ไม่พบ/, bad);
  assert.throws(() => saveOutput(place, '../../x', 'a', Buffer.from('')), /ไม่พบ/);
  assert.deepEqual(listOutputs(place, 'J-22222222'), []);
});
