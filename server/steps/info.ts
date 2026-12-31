// S2 "ข้อมูลครบไหม": decided by code from the version's rules, with no AI.
// A rule says: a message about these topics must have this (e.g. an order number); if it does not, ask this.
// Code, not AI, because the rule is plain and the same answer must come every time; the rules live in the version, so changing them is a new version.
import type { InfoRule } from '../versions.ts';

export type Answer = { question: string; answer: string };

/** the questions to ask, in the order of the rules; none = the message has what the rules need */
export function missingInfo(rules: InfoRule[] | undefined, message: string): { questions: string[]; detail: string } {
  const questions: string[] = [];
  const reasons: string[] = [];
  for (const rule of rules ?? []) {
    const topic = rule.when.find((word) => message.includes(word));
    if (!topic) continue;
    if (new RegExp(rule.has, 'u').test(message)) continue;
    if (!questions.includes(rule.ask)) questions.push(rule.ask);
    reasons.push(`พูดถึง "${topic}" แต่ไม่มีสิ่งที่ต้องใช้`);
  }
  return { questions, detail: questions.length ? reasons.join(' · ') : 'ข้อมูลครบตามกฎของรุ่นนี้' };
}

/** the message the next steps read: the customer's words, then what they answered when asked */
export function withAnswers(message: string, answers: Answer[]): string {
  if (!answers.length) return message;
  return `${message}\n\nข้อมูลที่ลูกค้าตอบเพิ่ม:\n${answers.map((a) => `- ${a.question} ${a.answer}`).join('\n')}`;
}
