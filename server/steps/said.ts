// A step that asked an AI, in words a person can read. No kind of step is known here.
import { hideOrders } from '../appAgents/shelf.ts';
import type { AskResult } from '../llm.ts';

/** the AI step as a person reads it: the orders and the message that went in, the answer as text */
export function sentAndAnswer(ask: AskResult): { input: string; output: string } {
  const a = ask.answer;
  const sentences = Array.isArray(a.sentences) ? a.sentences.map((s: any) => `${s.text}  ← ${s.source || '(ไม่อ้าง)'}`).join('\n') : null;
  const answer = a.answer ?? sentences ?? a.reason ?? '';
  const result = a.result ? `ผล: ${a.result === 'pass' ? 'ผ่าน' : a.result === 'flagged' ? 'ไม่ผ่าน' : 'ยังไม่ได้ตัดสิน'}\n` : a.risk ? `ผล: ${a.risk === 'high' ? 'เสี่ยงสูง' : 'ปกติ'}\n` : '';
  return { input: hideOrders(`คำสั่งระบบ:\n${ask.sent.system}\n\nข้อความที่ส่ง:\n${ask.sent.prompt}`), output: `${result}${answer}` };
}
