// The English pages show no Thai, no JSON of the kept file and no words of the app itself. The texts below are as the server keeps them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldWords, sourceWords, valueWords } from '../diffWords.js';
import { factWords, sentWords, testWords } from '../english.js';

const SENT = 'คำสั่งระบบ:\nYou do one step of a workflow.\n\nWrite <orders>.\n\nข้อความที่ส่ง:\n[คำสั่งของ agent “ตรวจคำตอบตามกฎ” รุ่น 1 เป็นของแอป ไม่แสดง]\n\n<facts>\nวันที่: 31 ธันวาคม 2569\nวัน: วันพฤหัสบดี\nเวลา: 19:45\ndecision: Approve\n</facts>';
test('what went into a step is shown without the orders of the app, and in English', () => {
  assert.equal(sentWords(SENT), '[Orders of an agent of the app, not shown]\n\n<facts>\nDate: 31 December 2026\nDay: Thursday\nTime: 19:45\ndecision: Approve\n</facts>');
  assert.equal(sentWords('ร่าง:\nHello'), 'Draft:\nHello'); assert.equal(sentWords('ลูกค้าถามเรื่องวันที่: พรุ่งนี้'), 'ลูกค้าถามเรื่องวันที่: พรุ่งนี้', 'what a person wrote in Thai stands as it is');
});
test('the date of today, the notes used and the account are said in English', () => {
  assert.equal(testWords('วันที่: 31 ธันวาคม 2569\nวัน: วันพฤหัสบดี\nเวลา: 19:45'), 'Date: 31 December 2026\nDay: Thursday\nTime: 19:45'); assert.equal(testWords('31 ธันวาคม 2569 วันพฤหัสบดี 19:45'), '31 December 2026, Thursday, 19:45');
  assert.equal(testWords('วันที่: 31 December 2026\nวัน: Thursday'), 'Date: 31 December 2026\nDay: Thursday', 'also when the round ran in English');
  assert.equal(testWords('A reply.\n\nโน้ตที่ใช้: Refund policy'), 'A reply.\n\nNotes used: Refund policy'); assert.equal(testWords('บัญชี Claude ในเครื่อง'), 'Claude account on this computer');
  assert.deepEqual([{ name: 'วันที่', value: '31 ธันวาคม 2569' }, { name: 'decision', value: 'Approve' }].map(factWords), [{ name: 'Date', value: '31 December 2026' }, { name: 'decision', value: 'Approve' }]);
});
test('what differs between two versions is said in words, not as the kept file has it', () => {
  const nameOf = (id) => ({ s3: 'Decide and write the reply', f1: 'Customer request', decision: 'Decision', 'my-skill': 'Refund skill' })[id] ?? id;
  assert.deepEqual(['does', 'check', 'approver', 'checksMore'].map(fieldWords), ['What it does', 'Checks', 'Approver', 'Checks written by hand']);
  assert.equal(valueWords('check', [{ rule: 'length', max: 900 }, { rule: 'contains', words: ['field:f1'] }, { rule: 'ai-reads', text: 'It is polite.' }], nameOf), 'At most 900 characters\nHas the exact text of “Customer request”\nIt is polite.');
  assert.equal(valueWords('approver', 'requester'), 'The person who asked for it'); assert.equal(valueWords('checksMore', [{ id: 's4.c4', v: 1, text: 'It is polite', critical: true }]), 'It is polite (critical)');
  assert.equal(valueWords('from', 'answer:s3', nameOf), 'what “Decide and write the reply” gives'); assert.equal(sourceWords('fact:วันที่'), '“Date”'); assert.equal(valueWords('must', ['output:decision:Decline', 'R2'], nameOf), '“Decline” in Decision\nR2');
  assert.equal(valueWords('input', { f1: 'A lamp' }, nameOf), 'Customer request: A lamp'); assert.equal(valueWords('skill', { kind: 'skill', id: 'my-skill', version: '1' }, nameOf), 'Refund skill, version 1'); assert.equal(valueWords('skills', [], nameOf), '—');
  for (const v of [{ a: { b: [1, { c: 'x' }] } }, [{ x: true }]]) assert.doesNotMatch(valueWords('anything', v), /[{}[\]"]/);
});
