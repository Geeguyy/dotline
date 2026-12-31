// The checks a draft goes through before a person reads it: two by code, one by a second AI.
import { ofAgent, withCode } from './appAgents/door.ts';
import { noteBody } from './brain.ts';
import type { Agent } from './appAgents/shelf.ts';
import type { AskResult, Llm, Route } from './llm.ts';
import { NoRecording } from './llm.ts';

export type CheckResult = { ok: boolean; detail: string; ask?: AskResult };

export function checkBanned(text: string, banned: string[]): CheckResult {
  const found = banned.map((w) => w.trim()).filter((w) => w && text.includes(w));
  if (found.length) return { ok: false, detail: `มีคำว่า “${found.join('”, “')}”` };
  return { ok: true, detail: 'ไม่พบคำต้องห้าม' };
}

export function checkLength(text: string, maxLength: number): CheckResult {
  // [...text] counts Thai letters as one each, like a person would
  const length = [...text].length;
  if (length === 0) return { ok: false, detail: 'ร่างว่าง' };
  if (length > maxLength) return { ok: false, detail: `${length} ตัวอักษร ยาวเกิน ${maxLength}` };
  return { ok: true, detail: `${length} ตัวอักษร (ไม่เกิน ${maxLength})` };
}

// every block name a prompt uses; text inside a block can open or close none of them, nor the block's own name
const BLOCKS = ['policy', 'customer', 'reply', 'rule', 'before', 'change', 'notes'];
const tagsOf = (names: string[]) => new RegExp(`<(\\/?)\\s*(${names.map((n) => n.replace(/[^a-z-]/gi, '')).join('|')})\\b([^>]*)>`, 'gi');

/** keeps text inside its block: a customer cannot close the block, or open another (e.g. <change>), and write orders there */
export function fence(name: string, text: string): string {
  const safe = text.replace(tagsOf([...BLOCKS, name]), '<$1 $2$3>');
  return `<${name}>\n${safe}\n</${name}>`;
}

export function policyText(notes: Record<string, { text: string }>): string {
  return Object.entries(notes).map(([name, note]) => `## ${name}\n${noteBody(note.text)}`).join('\n\n');
}

const JUDGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['result', 'reason'],
  properties: {
    result: { type: 'string', enum: ['pass', 'flagged'] },
    reason: { type: 'string', description: 'one short Thai sentence naming the words that decided it' },
  },
};

export async function judgeReply(
  llm: Llm,
  input: { message: string; reply: string; rule: string; notes: Record<string, { text: string }>; model: string; effort: string; route?: Route; agent?: Agent },
): Promise<CheckResult> {
  const agent = input.agent ?? withCode('judge'), prompt = [
    fence('rule', input.rule),
    fence('policy', policyText(input.notes)),
    fence('customer', input.message),
    fence('reply', input.reply),
    agent.parts['reply-end'],
  ].join('\n\n');
  try {
    const ask = await llm.ask({ purpose: 'judge', ...ofAgent(agent, input), system: agent.parts.reply, prompt, schema: JUDGE_SCHEMA, route: input.route, recordKey: input.reply });
    const ok = ask.answer.result === 'pass';
    return { ok, detail: String(ask.answer.reason ?? ''), ask };
  } catch (error) {
    // with no recorded answer the check cannot say "pass": a person must read it
    if (error instanceof NoRecording) return { ok: false, detail: 'ไม่มีคำตอบที่อัดไว้สำหรับร่างนี้ ตรวจความหมายไม่ได้ ต้องให้คนอ่านเอง' };
    throw error;
  }
}
