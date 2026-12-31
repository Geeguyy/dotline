// What a maker wrote in Thai, as English orders with a short Thai summary beside them: an AI follows English more exactly, and whoever approves reads the Thai. The original stays with the step
// (thai.was). Notes are never put into English, and a version that is kept already is never touched. The summary is about exactly these words (thai.of): mend the orders, and it is old.
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { building } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { lostIn } from '../lost.js';
import { Refusal } from '../util.ts';
import { askOnce, blockOf, isReal, wayOf } from './ask.ts';

/** beside the orders of a step: says = the summary in Thai · was = the Thai its maker wrote, '' when the Architect wrote the orders itself · of = the orders the summary is about · fine = words of the Thai that may go */
export type InThai = { says: string; was: string; of: string; fine: string[] };
/** what goes into a version. lost: what the Thai says and the orders do not, as they are now · fine: what its maker has read and let go */
export type ThaiBeside = { says: string; was: string; old?: true; lost?: string[]; fine?: string[] };
export function thaiOf(step: unknown, orders: string): ThaiBeside | undefined {
  const t = (step as { thai?: Partial<InThai> | null }).thai;
  if (!t || typeof t.says !== 'string' || !t.says.trim()) return undefined;
  const was = String(t.was ?? '').slice(0, 8000), all = was ? lostIn(was, orders) : [], fine = (Array.isArray(t.fine) ? t.fine.map(String) : []).filter((w) => all.includes(w)), lost = all.filter((w) => !fine.includes(w));
  return { says: t.says.trim().slice(0, 1000), was, ...(String(t.of ?? '').trim() === orders ? {} : { old: true as const }), ...(lost.length ? { lost } : {}), ...(fine.length ? { fine } : {}) };
}

const SCHEMA = { type: 'object', additionalProperties: false, required: ['english', 'thai'], properties: { english: { type: 'string' }, thai: { type: 'string' } } };

/** one question to the agent that puts orders into English, the same for a maker and in the Playground of the app's owner (appAgents/tries.ts) */
export const englishAsk = (agent: Agent, text: string) => ({ purpose: 'english' as const, system: agent.parts.system, prompt: [agent.parts.orders, blockOf('orders', text)].join('\n\n'), schema: SCHEMA });
export async function toEnglish(context: Context, user: User, body: { text?: unknown }) {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!/[\u0E00-\u0E7F]/.test(text)) throw new Refusal('ข้อความนี้ไม่มีภาษาไทยให้แปลง');
  if ([...text].length > 8000) throw new Refusal('ยาวเกิน 8,000 ตัวอักษร', 413);
  const agent = building(context, user, 'english');
  if (!isReal(wayOf(context))) throw new Refusal('ตัวแทนในเครื่องแปลงเป็นอังกฤษไม่ได้ ต้องต่อ AI จริงก่อน ระหว่างนี้คำสั่งภาษาไทยใช้ได้ตามที่เขียน', 409);
  const ask = await askOnce(context, user, 'try', agent, englishAsk(agent, text)), english = String(ask.answer.english ?? '').trim(), says = String(ask.answer.thai ?? '').trim();
  if (!english || !says) throw new Refusal('AI ตอบไม่ครบ ลองอีกครั้ง', 502);
  const lost = lostIn(text, english); // it changes the order: said, and it stays said until somebody mends it or says that it may go
  return { english, says, was: text, lost, mode: ask.mode, model: ask.model };
}
