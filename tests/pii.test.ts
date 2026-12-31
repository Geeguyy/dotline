import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADDRESS_MASK, PHONE_MASK, maskPersonalInfo } from '../server/pii.ts';

test('phone numbers are masked in every common way of writing them', () => {
  for (const phone of ['0812345678', '081-234-5678', '081 234 5678', '+66812345678', '02-123-4567']) {
    const out = maskPersonalInfo(`โทรกลับที่ ${phone} นะคะ`);
    assert.equal(out.text, `โทรกลับที่ ${PHONE_MASK} นะคะ`, phone);
    assert.equal(out.count, 1);
  }
});

test('an address is masked up to its postcode', () => {
  const out = maskPersonalInfo('ส่งของมาที่ บ้านเลขที่ 99/12 ซอยสุขใจ ถนนสายหนึ่ง แขวงบางนา เขตบางนา กรุงเทพ 10260 ด้วยค่ะ');
  assert.equal(out.text, `ส่งของมาที่ ${ADDRESS_MASK} ด้วยค่ะ`);
  const short = maskPersonalInfo('ที่อยู่ 45/7 หมู่ 3 ต.ในเมือง จ.ขอนแก่น');
  assert.equal(short.text, `ที่อยู่ ${ADDRESS_MASK}`);
});

test('numbers that are not phones or addresses stay', () => {
  const text = 'ทีมงานตรวจ 3–5 วันทำการ ส่งรูปภายใน 48 ชั่วโมง เลขคำสั่งซื้อ 12345 วันที่ 12/12';
  assert.deepEqual(maskPersonalInfo(text), { text, count: 0 });
});

test('only the address is hidden: the number of an order, a receipt, a parcel or an account stays, and so does what the customer asks', () => {
  for (const text of ['คำสั่งซื้อเลขที่ 100245 แจกันแตก ขอเงินคืนวันนี้', 'ใบเสร็จเลขที่ 4471 ยอดไม่ตรง ช่วยดูให้หน่อย', 'พัสดุเลขที่ 88213 ยังไม่ถึงเลย', 'ออเดอร์เลขที่ 1002 ขอเปลี่ยนสี', 'บัญชีเลขที่ 123-4-56789-0 โอนแล้วนะคะ', 'บัญชีเลขที่ 0123456789 โอนแล้วนะคะ',
    'เลขที่คำสั่งซื้อ 100245', 'หมายเลขพัสดุ: 0899912345 ถึงไหนแล้ว', 'ออเดอร์ของผมเลขที่ 1002 ส่งไปจังหวัดไหน ถนนอะไร', 'ใบเสร็จเลขที่ 12/345 ออกที่สาขาถนนสุขใจ', 'เลขที่ 100245 ค่ะ', 'Order เลขที่ 5512']) assert.deepEqual(maskPersonalInfo(text), { text, count: 0 }, text);
  for (const [text, kept] of [
    ['ที่อยู่ เลขที่ 12 คำสั่งซื้อเลขที่ 100245', `ที่อยู่ ${ADDRESS_MASK} คำสั่งซื้อเลขที่ 100245`],
    ['คำสั่งซื้อเลขที่ 100245 ส่งไปที่ เลขที่ 55 ถนนสายหนึ่ง เขตบางนา กรุงเทพ 10260 ค่ะ', `คำสั่งซื้อเลขที่ 100245 ส่งไปที่ ${ADDRESS_MASK} ค่ะ`],
    ['บ้านเลขที่ 99/12 ถนนสายหนึ่ง ขอเงินคืนวันนี้ คำสั่งซื้อ 100245', `${ADDRESS_MASK} ขอเงินคืนวันนี้ คำสั่งซื้อ 100245`],
    ['ส่งพัสดุมาที่บ้าน เลขที่ 55 ซอยสุขใจ', `ส่งพัสดุมาที่บ้าน ${ADDRESS_MASK}`],
    ['99/12 หมู่ 3 ต. บ้านใหม่ จ. ขอนแก่น', ADDRESS_MASK],
    ['พัสดุ 0812345678 โทรมาหน่อย', `พัสดุ ${PHONE_MASK} โทรมาหน่อย`], ['คำสั่งซื้อเลขที่ 100245 โทร 081-234-5678', `คำสั่งซื้อเลขที่ 100245 โทร ${PHONE_MASK}`],
  ]) assert.equal(maskPersonalInfo(text).text, kept, text);
});
