// Words of Projects, Overview and the workflow page as P1-B left them. Each in English and in Thai; every key is new (test: live/test/pages.test.mjs).
import { both } from './words.js';
export const ROWS = {
  'nx.col': ['Next action', 'สิ่งที่ทำต่อ'], 'nx.dash': ['Nothing to do here now', 'ตอนนี้ไม่มีอะไรต้องทำ'],
  'nx.test': ['Test workflow', 'ทดสอบ workflow'], 'nx.testWhy1': ['Nothing keeps it from running. 1 test case is ready.', 'รันได้แล้ว มีกรณีทดสอบพร้อม 1 กรณี'], 'nx.testWhy': ['Nothing keeps it from running. {n} test cases are ready.', 'รันได้แล้ว มีกรณีทดสอบพร้อม {n} กรณี'],
  'nx.result': ['Review latest result', 'ดูผลล่าสุด'], 'nx.resultWhy': ['{a} of {b} cases passed, {when}.', 'ผ่าน {a} จาก {b} กรณี {when}'], 'nx.again': ['Test again', 'ทดสอบอีกครั้ง'],
  'nx.running': ['Follow the running test', 'ดูการทดสอบที่กำลังรัน'], 'nx.runningWhy': ['A round of tests is going on.', 'กำลังทดสอบอยู่'], 'nx.wait': ['Decide in the waiting run', 'ตัดสินใจในรอบที่รออยู่'], 'nx.waitWhy': ['The run stands still until a person decides.', 'รอบนี้หยุดรอจนกว่าจะมีคนตัดสินใจ'],
  'nx.stop': ['Resolve what keeps it from running', 'แก้สิ่งที่ทำให้ยังรันไม่ได้'], 'nx.stopSee': ['See what is missing', 'ดูสิ่งที่ขาด'],
  'nx.attnShow': ['Show what needs attention', 'แสดงสิ่งที่ต้องดู'], 'nx.attnHide': ['Hide what needs attention', 'ซ่อนสิ่งที่ต้องดู'], 'nx.open': ['Open the run', 'เปิดรอบทดสอบ'], 'nx.fill': ['{what} · {n}', '{what} · {n}'],
  'nx.leadV': ['Each case sends one set of inputs through {v} and holds the result against what you expect.', 'แต่ละกรณีส่งข้อมูลหนึ่งชุดผ่าน {v} แล้วเทียบผลกับที่คาดไว้'],
  'nx.all': ['Show all', 'แสดงทั้งหมด'], 'nx.less': ['Show less', 'ย่อ'],
};
both(ROWS);
