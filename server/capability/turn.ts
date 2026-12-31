// A step that asks an AI, in a job that came by MCP: the AI of the person answers it. The kinds of step (../steps/) know nothing of this. They ask as they always do; what they get is an answer the client
// has given already, or the round stops there and keeps the question. When the answer comes the same step runs again from its beginning, and finds it (../workflow.ts).
import type { AskRequest, AskResult } from '../llm.ts';

/** a question that waits for the client: what it reads and the shape the answer must have. turn: its number, which the answer must name */
export type Turn = { turn: string; no: number; of: string; system: string; prompt: string; schema: object; since: string };
export type Given = { answer: Record<string, unknown>; ms: number; by: string };
/** kept in the state of the round: the answers the client gave to the step it stands at, and the question that is open */
export type ClientState = { step: string; given: Given[]; open: Turn | null };
export const MOST_ANSWER = 256 * 1024;

/** the question no answer is there for: it stops the round, and is no error */
export class ClientTurn extends Error { request: AskRequest; no: number; constructor(request: AskRequest, no: number) { super('รอ AI ของผู้ใช้'); this.request = request; this.no = no; } }

/** the AI of a job by MCP. Nothing of the company is asked: no account, no key, no money. Tokens and cost nobody here can know */
export function clientAsk(given: Given[]): (request: AskRequest) => Promise<AskResult> {
  let n = 0;
  return async (request) => {
    const got = given[n++];
    if (!got) throw new ClientTurn(request, n);
    return { answer: got.answer, tokensIn: 0, tokensOut: 0, ms: got.ms, mode: 'client', brand: null as never, effort: '', model: got.by, note: 'AI ของผู้ใช้ (client แจ้ง)', command: '', sent: { system: request.system, prompt: request.prompt } };
  };
}

type Shape = { type?: string; enum?: unknown[]; required?: string[]; properties?: Record<string, Shape>; additionalProperties?: boolean; items?: Shape };
/** does an answer fit the shape that was asked for? In English, for the client; null = it does */
export function misfit(value: unknown, shape: Shape, at = 'answer'): string | null {
  const is = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (shape.type && is !== (shape.type === 'integer' ? 'number' : shape.type)) return `${at} must be ${shape.type}, not ${is}`;
  if (shape.enum && !shape.enum.includes(value)) return `${at} must be one of: ${shape.enum.join(', ')}`;
  if (shape.type === 'object') {
    const given = value as Record<string, unknown>, known = shape.properties ?? {};
    const missing = (shape.required ?? []).find((k) => !Object.hasOwn(given, k)), strange = shape.additionalProperties === false ? Object.keys(given).find((k) => !Object.hasOwn(known, k)) : undefined;
    if (missing) return `${at}.${missing} is missing`;
    if (strange) return `${at}.${strange.slice(0, 40)} is not asked for`;
    for (const [k, v] of Object.entries(given)) { const bad = known[k] && misfit(v, known[k], `${at}.${k}`); if (bad) return bad; }
  }
  if (shape.type === 'array' && shape.items) for (const [i, v] of (value as unknown[]).entries()) { const bad = misfit(v, shape.items, `${at}[${i}]`); if (bad) return bad; }
  return null;
}
