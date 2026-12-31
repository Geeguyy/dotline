// A price as people write it (S3 of the tester of M1): story R2 says that a price is only ever the one in the table, and "199.-" passed because nothing said บาท.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRule, pricesIn } from '../server/steps/rules.ts';

const PRICED: [string, string[]][] = [
  ['ค่าตรวจ 199 บาทค่ะ', ['199']], ['ชิ้นละ 199.- ค่ะ', ['199']], ['1,290.-', ['1290']], ['199,-', ['199']], ['แค่ 199 บ. เท่านั้น', ['199']], ['199บ', ['199']], ['฿199', ['199']], ['฿ 1,290.50', ['1290.5']], ['199 THB', ['199']], ['THB 199', ['199']], ['199 Baht', ['199']],
  ['ราคา 199 ค่ะ', ['199']], ['ราคา: 199', ['199']], ['ราคาเริ่มต้นที่ 1,290 นะคะ', ['1290']], ['ราคา 2 ชิ้น 399 ค่ะ', ['399']], ['ค่าส่ง 50 ค่ะ', ['50']], ['ค่าตรวจเช็ก 350 ค่ะ', ['350']], ['มัดจำ 500 ก่อนนะคะ', ['500']],
  ['๑๙๙ บาท', ['199']], ['ราคา ๑,๒๙๐ ค่ะ', ['1290']], ['300–500 บาท', ['300', '500']], ['ราคา 199-299', ['199', '299']], ['2 พันบาท', ['2000']], ['ราคา 2 พัน', ['2000']], ['1.5k บาท', ['1500']], ['สองร้อยบาท', ['200']], ['สองพันห้าร้อยบาท', ['2500']], ['ยี่สิบเอ็ดบาท', ['21']],
  ['ลด 10% เหลือ 1,161 บาท', ['1161']], ['ค่าตรวจ 300 บาท ถ้าซ่อมหักออกจากค่าซ่อม ภายใน 7 วัน', ['300']],
];
const NOT = ['ภายใน 48 ชั่วโมง', 'แจกันสูง 24 ซม.', 'โทร 1199', 'เลขคำสั่งซื้อ 100245', 'ค่าส่งของคำสั่งซื้อ 100245', 'ราคานี้ถึงวันที่ 31', 'ราคาเดิมภายใน 7 วัน', 'ราคาลด 10%', 'จ่ายภายใน 3 วัน', 'ค่าน้ำตาล 126', 'เปิด 9.00-18.00 น.', 'แอร์ 24,000 BTU', 'มี 3 บ้าน', '28/12/2026', '2026-12-28', 'รับประกัน 90 วัน', 'ใช้เวลา 3–5 วันทำการ'];
test('every way a price is written is a price, once', () => { for (const [text, want] of PRICED) assert.deepEqual(pricesIn(text), want, text); });
test('a number that is no price is none', () => { for (const text of NOT) assert.deepEqual(pricesIn(text), [], text); });
test('a price that is not in the note is caught however it is written; one that is there passes, also written in another way; and nothing says that no price was given when one stands there', () => {
  const see = (answer: string) => checkRule({ rule: 'only-listed', note: 'ราคา' }, { answer, input: {}, message: '', named: [], notes: { ราคา: { text: '- ค่าตรวจเช็ก 300 บาท\n- ล้างแอร์ สองพันบาท\n- รับประกัน 90 วัน' } } });
  for (const bad of ['199.-', '199 บ.', 'ราคา 199 ค่ะ', '฿199', '199 THB', '๑๙๙ บาท', 'สองร้อยบาท', '1,990 บาท', 'ค่าตรวจ 350 ค่ะ']) { const r = see(bad); assert.equal(r.ok, false, bad); assert.match(r.detail, /ไม่มีในโน้ต/); }
  for (const good of ['300.-', 'ค่าตรวจ 300 ค่ะ', '฿300', '๓๐๐ บาท', 'สามร้อยบาท', '2,000 บาท', '2 พันบาท']) assert.equal(see(good).ok, true, good);
  assert.deepEqual(see('ช่างไปถึงภายใน 48 ชั่วโมง'), { ok: true, detail: 'ไม่พบตัวเลขที่เป็นราคา' });
});
