// What every way to the AI shares: the request, the answer, and the names of the ways.
// A way is a brand (who made the AI) and how it is reached (an account on this machine, an API key, or recorded answers).
import { Refusal } from '../util.ts';

export type Brand = 'claude' | 'codex';
export type Way = 'account' | 'api' | 'recorded' | 'stand-in';
export type Route = { brand: Brand; way: Way };

/** the id kept in SQL for each way; "claude-local" and "api" are the names rows had before Codex came */
export type RouteId = 'recorded' | 'stand-in' | 'claude-local' | 'codex-local' | 'claude-api' | 'openai-api';

export const BRANDS: Record<Brand, string> = { claude: 'Claude', codex: 'Codex (OpenAI)' };
export const WAYS: Record<Way, string> = { account: 'บัญชีในเครื่อง', api: 'API', recorded: 'คำตอบที่อัดไว้', 'stand-in': 'ตัวแทนในเครื่อง' };

export function routeId(route: Route): RouteId {
  if (route.way === 'recorded' || route.way === 'stand-in') return route.way;
  if (route.way === 'account') return route.brand === 'claude' ? 'claude-local' : 'codex-local';
  return route.brand === 'claude' ? 'claude-api' : 'openai-api';
}

export type AskRequest = {
  purpose: 'draft' | 'draft-cited' | 'risk' | 'judge' | 'brain-ask' | 'brain-quiz' | 'brain-grade' | 'step' | 'step-sort' | 'step-ask'
    | 'bare' | 'architect' | 'architect-change' | 'architect-ask' | 'architect-fill' | 'english' | 'propose' | 'group' // M5: compare/ways.ts, architect/, quality/
    | `slot-${'ask' | 'brain' | 'layout' | 'write' | 'cases' | 'check'}`; // a subagent in a slot of a main agent (appAgents/team.ts)
  agent?: { id: string; version: number; slot?: string; team?: number }; // one of the app's own agents asks (appAgents/): its calls are counted under its name and version
  system: string;
  prompt: string;
  schema: object;
  model: string;
  effort: string;
  recordKey: string; // the text a recorded answer is found by (the customer message, or the reply being judged)
  route?: Route;     // which way to ask; when left out, the machine's default (local/config.json llmMode)
  operator?: object; // the owner's own sign-in answers an engineer account joined to them (ai/operator.ts makes it, and nobody else can)
  timeoutMs?: number;
  images?: { path: string; type: string }[]; // pictures that go with the prompt; a way that cannot take them leaves them out and does not say saw
  recordedDir?: string; // where recorded answers of this request's project are read and saved (llm.ts forRecordings)
  onHold?: (usd: number) => void; // an API way only: told the money held for this call, just before it goes out (llm.ts)
  onWho?: (who: { provider: Brand; model: string; effort: string }) => void; // a step of a workflow that the operator tests: told who is asked, just before (ai/operator.ts)
  sharedRecordedDir?: string; // read too, never saved to: the answers that come with the app
};

export type AskResult = {
  answer: Record<string, unknown>;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  mode: RouteId | 'client'; // client: the person's own AI, by MCP (capability/turn.ts); its brand is not known, and its model is what the program says of itself
  brand: Brand;
  effort: string;
  model: string;
  note: string;      // shown in the trace, e.g. which recording was used
  command: string;   // what was really sent besides the text: the CLI flags or the API fields, secrets hidden
  saw?: true;        // the pictures of the request went along
  missed?: string[]; // names of pictures of which this AI got the name alone (steps/made.ts)
  sent: { system: string; prompt: string }; // exactly what went to the AI, shown in the trace
};

/** what one way does; the door (llm.ts) checks status() before ask() and never tries another way */
export type Provider = {
  id: RouteId;
  maxOutputTokens?: number; // the API ways: the most an answer may be, used to hold money before the call
  status: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  ask: (request: AskRequest) => Promise<Omit<AskResult, 'sent'>>;
};

/** an AI call in a job that took longer than allowed: the job may be tried again */
export class AiTimeout extends Error {}

/** recorded mode has nothing saved for this text */
export class NoRecording extends Error {
  purpose: string;
  constructor(message: string, purpose = '') {
    super(message);
    this.purpose = purpose;
  }
}

/** the chosen way cannot be used now; the person must choose another (503, said in Thai) */
export class RouteUnavailable extends Refusal {
  constructor(reason: string) {
    super(`ทางที่เลือกใช้ไม่ได้ตอนนี้: ${reason} · เลือกยี่ห้อหรือทางอื่นแล้วถามใหม่ ระบบไม่สลับไปทางอื่นให้เอง`, 503);
  }
}

/** the way to the AI is shut in the middle of a round (signed out, used up, a model that is gone): the round stops there and keeps what it did. No step of a workflow has a way around it */
export class AiClosed extends Refusal {}
