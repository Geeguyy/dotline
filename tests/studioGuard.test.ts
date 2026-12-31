// The guard against made-up things (server/studio/madeUp.ts): what the request says in other words passes, a number, a name, an address or a service that it does not have is refused. Sentences of many kinds of work, half in Thai.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { madeUp } from '../server/studio/fill.ts';

const JOBS: { asked: string; right: string[]; wrong: string[] }[] = [
  { asked: 'ช่วยทำ workflow เขียนแคปชันสินค้าให้ร้านของเรา ใช้ภาษาสุภาพ ยาวไม่เกิน 150 ตัวอักษร แล้วให้คนอนุมัติ', // the sentences of the director
    right: ['ตรวจว่าแคปชันเรียบร้อยก่อนส่งให้คน', 'ใช้คำที่คนทั่วไปในห้างสรรพสินค้าเข้าใจ', 'ใช้ภาษาสามัญที่สุภาพ', 'ใช้ร่วมกันทั้งสองขั้น', 'ตรวจอย่างละเอียดและร้อยเรียงคำให้อ่านง่าย', 'ยาวไม่เกินหนึ่งร้อยห้าสิบตัวอักษร'],
    wrong: ['โพสต์ลงไลน์และเฟซบุ๊ก', 'ยาวไม่เกิน 200 ตัวอักษร', 'ลดราคาห้าสิบเปอร์เซ็นต์', 'ส่งเข้า LINE', 'ส่งลงLINE', 'ให้ Anna อนุมัติ', 'ลดราคา 20%'] },
  { asked: 'Write two short captions from a product note, at most 150 characters. A person approves.',
    right: ['Checks the JSON has two captions', 'Reads the note in Thai or English', 'Picks the better of the two captions', 'Both captions stay under one hundred and fifty characters', '1. Read the note\n2. Write the captions'],
    wrong: ['At most 200 characters', 'Posts them to LINE', 'Anna is told, and then Anna approves', 'Cuts the price by 20%', 'Cuts the price by fifty percent'] },
  { asked: 'อ่านใบแจ้งหนี้ที่ลูกค้าส่งมา ดึงยอดเงินกับวันครบกำหนด ถ้ายอดเกินห้าหมื่นบาทให้หัวหน้าดูก่อน',
    right: ['ตรวจว่ายอดเกิน 50,000 บาทหรือไม่', 'แยกยอดเงินออกจากข้อความในไฟล์ PDF', 'ดูว่ารายการในตารางสี่เหลี่ยมไม่ตกหล่น', 'เทียบทั้งสองค่ากับต้นฉบับ', 'เก็บผลจากขั้นที่สองไว้ให้หัวหน้า', 'ตรวจว่าไม่มีรายการหกหล่น'],
    wrong: ['ส่งต่อถ้ายอดเกินหนึ่งแสนบาท', 'เตือนก่อนครบกำหนดสามวัน', 'ส่งอีเมลไปที่ pay@siam-billing.co.th', 'แจ้งหัวหน้าทางไลน์', 'ให้ผู้จัดการสองคนอนุมัติ', 'จ่ายผ่านพร้อมเพย์'] },
  { asked: 'สรุปรีวิวของลูกค้าทุกสัปดาห์ แยกคำชมกับคำติ แล้วส่งให้ทีมทางไลน์',
    right: ['ส่งสรุปเข้า LINE ของทีม', 'ดูรีวิวออนไลน์ที่ลูกค้าเขียน', 'แยกให้ถูกทั้งสองแบบ', 'ใช้น้ำเสียงแสนสุภาพและเป็นกลาง'], wrong: ['ส่งสรุปทุกวันที่ห้า', 'อ่านรีวิวจากช้อปปี้', 'เลือกรีวิวมาสิบข้อ', 'ส่งให้ลูกค้าหลายพันราย'] },
  { asked: 'Sort incoming support tickets by topic and answer those about delivery from our delivery note. Escalate angry customers to a person within twenty minutes.',
    right: ['Hands an angry customer to a person within 20 minutes', 'Answers in English, Thai or Japanese, as the customer wrote', 'Keeps the topic and the answer as CSV', 'Checks these two answers against the note'],
    wrong: ['Hands over within forty minutes', 'Reads the tickets from Zendesk', 'Tells the three managers', 'Gives a discount of ten dollars', 'See https://help.example.com'] },
  { asked: 'Screen CVs for a nurse: check the licence and at least 3 years on a ward, then rank them. Ask me when something is missing.', right: ['Checks that three years on a ward are there', 'Reads each CV as PDF or DOCX', 'Says what is missing in the French papers'], wrong: ['Checks for five years on a ward', 'Looks the licence up at Siriraj', 'Posts the list on LinkedIn'] },
];
for (const { asked, right, wrong } of JOBS) test(`nothing made up, nothing right refused: ${asked.slice(0, 50)}`, () => {
  assert.deepEqual(right.filter((x) => madeUp(x, asked)), [], 'right, and refused'); assert.deepEqual(wrong.filter((x) => !madeUp(x, asked)), [], 'made up, and passed');
});
