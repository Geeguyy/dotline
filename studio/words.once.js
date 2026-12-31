// Words of ONCE: the one card, what stands at the run, and proof. Each in English and in Thai; every key is new (test: live/test/once.test.mjs).
import { both } from './words.js';
export const ROWS = {
  'oc.one': ['One question about this workflow', 'มี 1 คำถามเกี่ยวกับ workflow นี้'], 'oc.many': ['{n} questions about this workflow', 'มี {n} คำถามเกี่ยวกับ workflow นี้'],
  'oc.lead': ['Answer them all here and confirm once. Where there is advice, it is chosen already.', 'ตอบทั้งหมดตรงนี้แล้วยืนยันครั้งเดียว ข้อที่มีคำแนะนำเลือกไว้ให้แล้ว'], 'oc.leadPlain': ['Answer here and confirm once.', 'ตอบตรงนี้แล้วยืนยันครั้งเดียว'],
  'oc.advice': ['Advice', 'แนะนำ'], 'oc.noAdvice': ['There is no advice here. The choice is yours.', 'ข้อนี้ไม่มีคำแนะนำ คุณเป็นคนเลือก'], 'oc.optional': ['You may leave this open.', 'ข้อนี้เว้นไว้ได้'],
  'oc.own': ['Write your answer', 'เขียนคำตอบ'], 'oc.confirm': ['Confirm answers', 'ยืนยันคำตอบ'], 'oc.busy': ['Your answers are being put in…', 'กำลังใส่คำตอบของคุณ…'], 'oc.left': ['Still to answer: {n}', 'ยังไม่ได้ตอบ {n} ข้อ'], 'oc.all': ['Every question has an answer.', 'ตอบครบทุกข้อแล้ว'],
  'oc.done': ['Your answers are in the workflow.', 'ใส่คำตอบของคุณใน workflow แล้ว'], 'oc.waits': ['The agent also wants to change something else. Read it, then press Apply.', 'agent อยากแก้ส่วนอื่นด้วย อ่านก่อนแล้วกด Apply'], 'oc.no': ['The answers could not be put in. They are still here.', 'ใส่คำตอบไม่ได้ คำตอบของคุณยังอยู่ตรงนี้'],
  'oc.stale': ['The workflow changed since this card was drawn. What you wrote is kept. Look once more, then confirm.', 'workflow เปลี่ยนไปหลังจากการ์ดนี้ขึ้น สิ่งที่คุณเขียนยังอยู่ ดูอีกครั้งแล้วยืนยัน'],
  'oc.next1': ['Answer one question', 'ตอบ 1 คำถาม'], 'oc.nextN': ['Answer {n} questions', 'ตอบ {n} คำถาม'], 'oc.answer': ['Answer', 'ตอบ'], 'oc.also': ['Get it ready to test', 'เตรียมให้พร้อมทดสอบ'],
  'ar.h': ['At the run', 'ตอนรัน'], 'ar.lead': ['The workflow is not unfinished because of these.', 'สิ่งเหล่านี้ไม่ได้ทำให้ workflow ไม่เสร็จ'],
  'ar.input': ['{name}: one {kind} file ({ends}), at most {most}', '{name}: ไฟล์{kind} 1 ไฟล์ ({ends}) ไม่เกิน {most}'], 'ar.inputHow': ['Give it in Claude Code or Codex when you run this. The file stays on your computer.', 'ให้ไฟล์ใน Claude Code หรือ Codex ตอนรัน ไฟล์อยู่ในเครื่องของคุณ'],
  'ar.k.image': ['picture', 'ภาพ'], 'ar.k.table': ['table', 'ตาราง'], 'ar.k.sound': ['sound', 'เสียง'], 'ar.k.video': ['video', 'วิดีโอ'], 'ar.k.file': ['input', 'ข้อมูล'],
  'ar.ability': ['Your AI has to be able to: {what}', 'AI ของคุณต้องทำสิ่งนี้ได้: {what}'], 'ar.abilityHow': ['Claude Code or Codex does it with its own tools. If it cannot, it says so.', 'Claude Code หรือ Codex ทำด้วยเครื่องมือของตัวเอง ถ้าทำไม่ได้ มันจะบอก'],
  'ar.client': ['Your own AI is not connected yet', 'ยังไม่ได้เชื่อม AI ของคุณ'], 'ar.clientHow': ['Connect Claude Code or Codex once. Tests here work without it.', 'เชื่อม Claude Code หรือ Codex ครั้งเดียว ทดสอบในหน้านี้ได้โดยไม่ต้องเชื่อม'],
  'ar.test': ['Test with your AI', 'ทดสอบกับ AI ของคุณ'], 'ar.testWhy': ['The workflow is ready. This test needs your own AI: Claude Code or Codex.', 'workflow พร้อมแล้ว การทดสอบนี้ต้องใช้ AI ของคุณเอง คือ Claude Code หรือ Codex'],
  'ar.atRun': ['Given at the run', 'ให้ตอนรัน'], 'oc.at': ['Step: “{name}”.', 'ขั้น: “{name}”'],
  'ar.you': ['You give there', 'สิ่งที่คุณให้ที่นั่น'], 'ar.given': ['Given', 'ไฟล์ที่ให้'], 'ar.givenHow': ['As your AI described it. The file itself is not in dotline.', 'ตามที่ AI ของคุณบอก ไฟล์จริงไม่ได้อยู่ใน dotline'], 'ar.stayT': ['It cannot run here yet', 'ยังรันที่นี่ไม่ได้'],
  'pf.h': ['Proof', 'หลักฐาน'], 'pf.rule': ['Rule', 'กฎ'], 'pf.said': ['What the AI said', 'สิ่งที่ AI บอก'], 'pf.checked': ['What dotline checked', 'สิ่งที่ dotline ตรวจ'], 'pf.nothing': ['It said nothing', 'ไม่ได้บอกอะไร'],
  'pf.sum': ['{a} of {b} rules passed', 'ผ่าน {a} จาก {b} กฎ'], 'pf.none': ['No rule was checked yet.', 'ยังไม่ได้ตรวจกฎข้อใด'],
  'pf.pass.dotline': ['Checked by dotline', 'dotline ตรวจแล้ว'], 'pf.pass.form': ['Format checked', 'ตรวจรูปแบบแล้ว'], 'pf.pass.person': ['Checked by a person', 'คนตรวจแล้ว'], 'pf.fail': ['Does not meet the rule', 'ไม่เป็นไปตามกฎ'], 'pf.missing': ['Missing: nothing came', 'ขาด: ไม่มีอะไรส่งมา'], 'pf.unproved': ['Not checked: nobody could check it', 'ยังไม่ได้ตรวจ: ไม่มีใครตรวจได้'],
  'cb.dotline': ['Checked by dotline', 'dotline ตรวจ'], 'cb.ai': ['Checked by your AI', 'AI ของคุณตรวจ'], 'cb.both': ['Checked by dotline and your AI', 'dotline และ AI ของคุณตรวจ'], 'cb.form': ['Format checked', 'ตรวจรูปแบบ'],
  'cb.sham': ['Checked by a simulated AI', 'AI จำลองตรวจ'], 'cb.bothSham': ['Checked by dotline and a simulated AI', 'dotline และ AI จำลองตรวจ'],
};
both(ROWS);
