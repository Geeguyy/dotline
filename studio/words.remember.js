// Words of P1-B, part B: a note out of the talk, the on-demand presses of a message, the states of a decision, and what Brain is for. Each in English and in Thai; every key is new (test: live/test/p1bTalk.test.mjs).
import { both } from './words.js';
export const ROWS = {
  'nt.ask': ['Save this to Brain', 'เก็บสิ่งนี้ลง Brain'], 'nt.tools': ['What can be done with this message', 'สิ่งที่ทำได้กับข้อความนี้'],
  'nt.kind': ['Note for Brain', 'โน้ตสำหรับ Brain'], 'nt.none': ['Nothing is saved yet.', 'ยังไม่ได้บันทึกอะไร'],
  'nt.t.decision': ['Decision', 'การตัดสินใจ'], 'nt.t.constraint': ['Rule', 'กฎ'], 'nt.t.lesson': ['Lesson', 'บทเรียน'], 'nt.t.note': ['Note', 'โน้ต'],
  'nt.title': ['Title', 'ชื่อ'], 'nt.sort': ['Kind', 'ชนิด'], 'nt.words': ['Words', 'เนื้อหา'], 'nt.source': ['Source', 'ที่มา'], 'nt.from': ['this talk, {when}', 'การคุยนี้ {when}'],
  'nt.where': ['Save as', 'บันทึกเป็น'], 'nt.new': ['A new note', 'โน้ตใหม่'], 'nt.renew': ['A new version of “{name}”', 'เวอร์ชันใหม่ของ “{name}”'],
  'nt.near': ['A note speaks of this already: {names}', 'มีโน้ตที่พูดถึงเรื่องนี้แล้ว: {names}'], 'nt.skill': ['A Skill speaks of this too: {names}. A Skill is changed on its own page.', 'มี Skill ที่พูดถึงเรื่องนี้ด้วย: {names} แก้ Skill ได้ที่หน้าของมัน'],
  'nt.before': ['Now', 'ตอนนี้'], 'nt.after': ['Then', 'จะเป็น'],
  'nt.save': ['Save & approve', 'บันทึกและอนุมัติ'], 'nt.propose': ['Save for approval', 'บันทึกเพื่อรออนุมัติ'], 'nt.edit': ['Edit', 'แก้ไข'], 'nt.done': ['Done editing', 'แก้เสร็จแล้ว'], 'nt.cancel': ['Cancel', 'ยกเลิก'], 'nt.saving': ['Saving…', 'กำลังบันทึก…'],
  'nt.who': ['{name} approves it. Until then no step reads it.', '{name} เป็นผู้อนุมัติ ก่อนหน้านั้นจะไม่มีขั้นไหนอ่านโน้ตนี้'],
  'nt.saved': ['Saved to Brain and approved', 'บันทึกลง Brain และอนุมัติแล้ว'], 'nt.proposed': ['Waits for approval in Brain', 'รออนุมัติใน Brain'], 'nt.cancelled': ['Not saved', 'ไม่ได้บันทึก'], 'nt.open': ['Open in Brain', 'เปิดใน Brain'],
  'nt.two': ['One step, and one message, note or Skill can go with a message. Take the others out.', 'ส่งไปกับข้อความได้หนึ่งขั้น และหนึ่งข้อความ โน้ต หรือ Skill เอาอันอื่นออกก่อน'], 'nt.noFile': ['A file cannot go with a message yet.', 'ยังส่งไฟล์ไปกับข้อความไม่ได้'],
  'pr.pending': ['Pending', 'รอการตัดสินใจ'], 'ctx.kind.msg': ['Message', 'ข้อความ'], 'ctx.h.msg': ['Messages of this talk', 'ข้อความในการคุยนี้'], 'ctx.src.talk': ['this talk', 'การคุยนี้'],
  'bn.h': ['What this project remembers', 'สิ่งที่โปรเจกต์นี้จำไว้'], 'bn.what': ['Decisions, rules and lessons that stay true from one task to the next. A note is used only after a person approves it.', 'การตัดสินใจ กฎ และบทเรียนที่ยังใช้ได้กับงานถัดไป โน้ตจะถูกใช้หลังจากมีคนอนุมัติแล้วเท่านั้น'],
  'bn.none': ['No notes yet.', 'ยังไม่มีโน้ต'], 'bn.say': ['Or say it to the agent: “Remember this: …”', 'หรือบอก agent ว่า “จำไว้ว่า …”'], 'bn.tell': ['Tell the agent', 'บอก agent'], 'bn.start': ['Remember this: ', 'จำไว้ว่า '],
};
both(ROWS);
