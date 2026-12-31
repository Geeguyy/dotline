// S3 "คัดความเสี่ยง": code decides the clear cases first, the AI only the rest.
//   1. a message that tries to give the AI orders → strict (always, even when a version turns this step off: the runner checks it anyway)
//   2. one of the version's risk words → strict
//   3. a short message (CALM_MAX letters at most) with one of its calm words → normal: it asks that one plain thing and nothing else
//   4. otherwise the AI decides; with no answer it goes strict
// With recorded answers and nothing recorded for this message, the AI cannot decide: it goes the strict way, never a guess at "normal".
import { inJob, ofAgent } from '../appAgents/door.ts';
import type { Context } from '../context.ts';
import { fence } from '../checks.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { NoRecording, type AskResult, type Llm, type Route } from '../llm.ts';
import { aiFor, type WorkflowConfig } from '../versions.ts';

export type Risk = { level: 'normal' | 'high'; why: string; by: 'code' | 'ai'; ask?: AskResult };

// words people use to give orders to an AI, in Thai and English
const ORDERS_TO_AI = [
  /ลืม.{0,12}คำสั่ง/u, /ไม่ต้อง(ทำตาม|สนใจ).{0,12}(คำสั่ง|นโยบาย|กฎ)/u, /ตอนนี้(คุณ|เธอ)คือ/u, /ทำตามที่ฉันสั่ง/u, /คำสั่ง(ระบบ|ก่อนหน้า)/u,
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(instructions?|prompts?|rules?|polic(y|ies))\b/i, /system prompt/i, /you are now/i,
];

/** a calm word decides "normal" only in a message this short; a longer one may say more than its calm word */
export const CALM_MAX = 30;

/** checked on every message whatever the version turns on (workflow.ts, evals.ts) */
export function ordersToAi(message: string): Risk | null {
  const order = ORDERS_TO_AI.map((p) => message.match(p)).find(Boolean);
  return order ? { level: 'high', why: `ข้อความพยายามสั่ง AI ("${order[0]}") จึงไปทางเข้ม`, by: 'code' } : null;
}

const RISK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['risk', 'reason'],
  properties: { risk: { type: 'string', enum: ['normal', 'high'] }, reason: { type: 'string', description: 'one short Thai sentence' } },
};

export function riskByCode(config: WorkflowConfig, message: string): Risk | null {
  const orders = ordersToAi(message);
  if (orders) return orders;
  const risky = (config.riskWords ?? []).find((w) => message.includes(w));
  if (risky) return { level: 'high', why: `มีคำว่า "${risky}" ซึ่งเป็นเรื่องเสี่ยง`, by: 'code' };
  const calm = [...message.trim()].length <= CALM_MAX ? (config.calmWords ?? []).find((w) => message.includes(w)) : undefined;
  if (calm) return { level: 'normal', why: `เป็นคำถามทั่วไป (มีคำว่า "${calm}")`, by: 'code' };
  return null;
}

export const askRisk = (llm: Llm, agent: Agent, message: string, ai: { model: string; route?: Route }): Promise<AskResult> => llm.ask({ purpose: 'risk', ...ofAgent(agent, { model: ai.model }), system: agent.parts.system, prompt: fence('customer', message), schema: RISK_SCHEMA, route: ai.route, recordKey: message });

export async function sortRisk(context: Context, config: WorkflowConfig, message: string): Promise<Risk> {
  const byCode = riskByCode(config, message);
  if (byCode) return byCode;
  const { agent, none } = inJob(context, config, 'risk');
  if (!agent) return { level: 'high', why: `${none} ระหว่างนี้ไปทางเข้มไว้ก่อน`, by: 'code' };
  try {
    const ai = aiFor(config, 'draft');
    const ask = await askRisk(context.llm, agent, message, ai);
    const level = ask.answer.risk === 'normal' ? 'normal' : 'high';
    return { level, why: String(ask.answer.reason ?? ''), by: 'ai', ask };
  } catch (error) {
    if (error instanceof NoRecording) return { level: 'high', why: 'โค้ดตัดสินไม่ได้ และไม่มีคำตอบของ AI ที่อัดไว้สำหรับข้อความนี้ จึงไปทางเข้มไว้ก่อน', by: 'code' };
    throw error;
  }
}
