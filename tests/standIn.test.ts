// The stand-in in the place of an AI: the same answer for the same input, always marked, never a verdict, never counted as an AI call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEAD, standInProvider } from '../server/ai/standIn.ts';

const ask = async (purpose: string, prompt: string) => (await standInProvider().ask({ purpose, prompt, system: '', schema: {}, model: '', effort: '', recordKey: '' } as any));
const NOTES = '<notes>\n[[ลาพักร้อน]]\n- ปีละ 10 วันทำการ\n- ขอล่วงหน้า 7 วัน\n\n[[ลาป่วย]]\n- ปีละไม่เกิน 30 วันทำการ\n- เกิน 2 วันต้องมีใบรับรองแพทย์\n</notes>';
const input = (text: string) => `${NOTES}\n\n<input>\n[คำถาม]: ${text}\n</input>`;

test('the same input gives the same answer, headed as what it is, and no tokens or time are made up', async () => {
  const [a, b] = [await ask('step', input('ลาป่วยได้กี่วัน')), await ask('step', input('ลาป่วยได้กี่วัน'))];
  assert.deepEqual(a, b);
  assert.ok(String(a.answer.answer).startsWith(HEAD));
  assert.match(String(a.answer.answer), /30 วันทำการ/);
  assert.deepEqual([a.answer.notes, a.tokensIn, a.tokensOut, a.mode], [['ลาป่วย'], 0, 0, 'stand-in']);
});
test('it says that it does not know when the notes do not speak of it', async () => {
  for (const q of ['เบิกค่าน้ำมันรถได้เท่าไร', 'ขอที่จอดรถเพิ่ม', 'เงินเดือนออกวันไหน']) assert.equal((await ask('step', input(q))).answer.known, false, q);
});
test('as a judge it never says pass or flagged', async () => {
  assert.equal((await ask('judge', '<rule>\nx\n</rule>\n<reply>\ny\n</reply>')).answer.result, 'not judged');
});
test('it reads the reply workflow too: its sentences come from policy lines, by their names', async () => {
  const { answer } = await ask('draft-cited', '<policy>\n[ร้าน: คืนเงิน] ทีมงานตรวจสอบก่อน 3–5 วันทำการ\n[ร้าน: ส่งช้า] ตรวจกับขนส่งแล้วแจ้งภายใน 1 วันทำการ\n</policy>\n\n<customer>\nอยากได้เงินคืน\n</customer>');
  assert.deepEqual((answer.sentences as any[])[1], { text: 'ทีมงานตรวจสอบก่อน 3–5 วันทำการ', source: 'ร้าน: คืนเงิน' });
});
