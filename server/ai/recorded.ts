// Recorded answers: saved earlier from real calls, replayed without any AI. The default for tests and for anyone with no account.
// A recording remembers which brand answered; one made before Codex came counts as Claude.
import fs from 'node:fs';
import path from 'node:path';
import { nowIso, sha16 } from '../util.ts';
import { NoRecording, type AskRequest, type AskResult, type Brand, type Provider } from './types.ts';

type Recording = {
  purpose: AskRequest['purpose'];
  key: string;
  keyText: string;
  brand?: Brand;
  topics?: string[];   // draft only: used when no recording matches the message exactly
  isDefault?: boolean; // draft only: used when no topic matches either
  answer: Record<string, unknown>;
  tokensIn: number;
  tokensOut: number;
  model: string;
  effort?: string;
  recordedAt: string;
};

/** in the note of a draft that was recorded for another message: whoever reads it is told so before anything else (jobRead.ts) */
const ANOTHER = 'ไม่ได้ร่างจากข้อความนี้จริง';
export const isForAnother = (note: string | null | undefined): boolean => Boolean(note?.includes(ANOTHER));
/** what the customer wrote, without the way it went and what a person asked to change */
const messageIn = (key: string): string => key.replace(/^ทางเข้ม: /, '').split('\nให้แก้: ')[0].trim();

/** another version of one of the app's agents is another question: an answer of version 1 is never replayed as one of version 2 */
const keyOf = ({ purpose, agent }: Pick<AskRequest, 'purpose' | 'agent'>, text: string): string => (agent && agent.version > 1 ? sha16(purpose, `v${agent.version}`, text.trim()) : sha16(purpose, text.trim()));

function readRecordings(dir: string): Recording[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Recording);
}

/** reads in the folder the request names: the recordings of its own project, never another's */
export function recordedProvider(): Provider {
  return {
    id: 'recorded',
    status: async () => ({ ok: true }),
    async ask(request) {
      const dir = request.recordedDir;
      if (!dir) throw new Error('ไม่รู้ว่าจะหาคำตอบที่อัดไว้ในโปรเจกต์ไหน (คำขอนี้ไม่ได้บอกโปรเจกต์)');
      const brand = request.route?.brand ?? 'claude';
      const all = [...readRecordings(dir), ...(request.sharedRecordedDir ? readRecordings(request.sharedRecordedDir) : [])].filter((r) => r.purpose === request.purpose && (r.brand ?? 'claude') === brand);
      const key = keyOf(request, request.recordKey);
      let found = all.find((r) => r.key === key);
      let note = 'คำตอบที่อัดไว้ ตรงกับข้อความนี้';
      const drafting = request.purpose === 'draft' || request.purpose === 'draft-cited';
      if (!found && drafting) {
        found = all.find((r) => r.topics?.some((word) => request.recordKey.includes(word)));
        note = `คำตอบที่อัดไว้ เลือกตามหัวข้อ ${ANOTHER}`;
      }
      if (!found && drafting) {
        found = all.find((r) => r.isDefault);
        note = `คำตอบที่อัดไว้ แบบทั่วไป ${ANOTHER}`;
      }
      if (found && isForAnother(note) && messageIn(found.keyText) === messageIn(request.recordKey)) note = 'คำตอบที่อัดไว้ ของข้อความนี้ แต่ไม่ได้แก้ตามที่ขอในรอบนี้';
      if (!found) throw new NoRecording('ไม่มีคำตอบที่อัดไว้สำหรับข้อความนี้', request.purpose);
      return {
        answer: found.answer, tokensIn: found.tokensIn, tokensOut: found.tokensOut, ms: 0, mode: 'recorded', brand, model: found.model,
        effort: found.effort ?? request.effort, note, command: `เล่นซ้ำคำตอบที่อัดไว้ เมื่อ ${found.recordedAt.slice(0, 10)}`,
      };
    },
  };
}

/** the texts that have a recorded answer (any brand), so the page can offer them as sample questions */
export function recordedKeys(dir: string, purpose: AskRequest['purpose']): string[] {
  return [...new Set(readRecordings(dir).filter((r) => r.purpose === purpose).map((r) => r.keyText))];
}

/** keeps a real answer so it can be replayed; one file per purpose, text and brand */
export function saveRecording(dir: string, request: AskRequest, result: Omit<AskResult, 'sent'>): void {
  fs.mkdirSync(dir, { recursive: true });
  const key = keyOf(request, request.recordKey);
  const recording: Recording = {
    purpose: request.purpose, key, keyText: request.recordKey.trim(), brand: result.brand,
    answer: result.answer, tokensIn: result.tokensIn, tokensOut: result.tokensOut, model: result.model, effort: result.effort, recordedAt: nowIso(),
  };
  const suffix = result.brand === 'claude' ? '' : `-${result.brand}`;
  fs.writeFileSync(path.join(dir, `${request.purpose}-${key}${suffix}.json`), JSON.stringify(recording, null, 2) + '\n');
}
