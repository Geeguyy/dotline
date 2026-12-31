import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { lackWords, rowWords, say, testWords, failLine, whyWords } from '../english.js';
const TH = /[\u0E00-\u0E7F]/, read = (f) => fs.readFileSync(new URL(`../../../server/${f}`, import.meta.url), 'utf8');
test('every code the checks can give has an English sentence, and none falls back', () => {
  const codes = new Set(['steps/bindings.ts', 'architect/draft.ts', 'architect/change.ts'].flatMap((f) => [...read(f).matchAll(/(?:code: '|add\('|say\(')([a-z]+(?:-[a-z]+)+|unbound)'/g)].map((m) => m[1])));
  assert.ok(codes.size > 12, [...codes].join());
  for (const code of codes) { const t = lackWords({ code, step: 's1', field: 'f1', words: 'ขั้น "Write" ยังไม่มี "Counter"' }, { steps: [{ id: 's1', name: 'Write' }], fields: [{ id: 'f1', name: 'Note' }] }); assert.doesNotMatch(t, TH, code); assert.doesNotMatch(t, /does not fit yet/, code); }
});
test('a refusal of the talk, the tests and the files says what to do, and the last fallback sends nobody round in a circle', () => {
  const last = say('ฮฮฮ'); assert.doesNotMatch(last, /no English|Platform Admin|look at Runs/); assert.match(last, /try once more/);
  for (const x of ['Claude API หยุดก่อนตอบครบ (7)', 'ไม่มีคำตอบที่อัดไว้สำหรับข้อความนี้', 'ร่างใหญ่เกินกว่าจะแก้ทางแชต', 'ไม่มีเคสที่ไม่ผ่านให้แก้ รันเคสก่อน', 'workflow นี้ไม่มีขั้นที่ตรวจคำตอบ', 'ไม่มีขั้นนี้ในร่าง', 'ทดสอบตอนนี้ไม่ได้ 7', 'ไฟล์ว่าง', 'ต้องส่งเป็น JSON', 'เขียนไฟล์ของโปรเจกต์ไม่ได้: x']) { assert.notEqual(say(x), last, x); assert.doesNotMatch(say(x), TH, x); }
});
test('a name in Thai stays a name, an unknown sentence is not shown, English passes', () => {
  assert.equal(rowWords({ op: 'change-case', words: 'แก้เคส "สั้น": คาดว่า' }), 'Change the test case “สั้น”'); assert.doesNotMatch(say('อะไรสักอย่าง'), TH); assert.equal(say('Already fine.'), 'Already fine.'); assert.match(say('ไม่พบโปรเจกต์นี้'), /no such project/);
});
test('an empty answer, an open result and an empty field are said in English', () => {
  assert.equal(testWords('AI ตอบว่าง'), 'The AI gave an empty answer'); assert.equal(testWords('หยุดที่ขั้น "Write": AI ตอบว่าง'), 'It stopped at “Write”: The AI gave an empty answer');
  assert.equal(testWords('ผล: ยังไม่ได้ตัดสิน\nดี'), 'Result: not decided\nดี'); assert.equal(testWords('ผล: ผ่าน'), 'Result: passed'); assert.equal(testWords('ผล: ไม่ผ่าน'), 'Result: not passed');
  assert.equal(testWords('Fee: ยังว่างอยู่'), 'Fee is empty'); assert.equal(testWords('เคสนี้ใส่ไม่ครบตามฟอร์ม: Fee, Date ยังว่างอยู่'), 'The case does not fill the form: Fee, Date is empty');
});
test('a check that failed is told by the line that failed, not by the first of its lines; a case kept without a reason takes it from there', () => {
  const output = 'ผ่าน: 112 ตัวอักษร ไม่เกิน 700\nPassed: The reply is polite.\nไม่ผ่าน: The reply does not contain the word BANANA.', done = [{ n: 1, step: 's4', output }, { n: 2, step: 's4', output: 'ผ่าน: 90 ตัวอักษร ไม่เกิน 700' }];
  assert.equal(failLine(output), 'Not passed: The reply does not contain the word BANANA.'); assert.equal(failLine('ผ่าน: 90 ตัวอักษร ไม่เกิน 700'), '');
  assert.equal(whyWords({ n: 1, why: '' }, done), 'Not passed: The reply does not contain the word BANANA.'); assert.equal(whyWords({ n: 2, why: null }, done), ''); assert.equal(whyWords({ n: 1, why: 'ไม่มีคำว่า "x"' }, done), testWords('ไม่มีคำว่า "x"'));
});
