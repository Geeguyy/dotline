// The stand-in: answers like an AI in shape, by code alone, on this machine. The same input always gives the same answer, headed [ตัวแทนในเครื่อง], so a workflow can be walked from
// end to end with no account and no money. It shows that the work goes through, never how good an answer would be: as a judge it says "not judged", and nothing it says is evidence.
// It reads what every AI reads, the prompt, by the blocks in it (<notes>, <input>, ...), so what it is given is what a real one would be given.
import { standInArchitect, standInChange, standInGroups, standInProposals, standInSlot } from '../architect/standIn.ts';
import type { AskRequest, Provider } from './types.ts';

export const HEAD = '[ตัวแทนในเครื่อง]';
const KNOWS = 0.4; // from this share of the question's own words on, a note is taken to be about it
// words that say nothing of what a question is about
const EMPTY = new Set(['ได้', 'ไหม', 'มั้ย', 'หรือ', 'หรือเปล่า', 'อะไร', 'อย่างไร', 'ยังไง', 'เท่าไร', 'เท่าไหร่', 'กี่', 'เมื่อไร', 'เมื่อไหร่', 'ที่ไหน', 'ไหน', 'ครับ', 'ค่ะ', 'คะ', 'นะ', 'จ้ะ', 'ดี', 'บ้าง', 'ต้อง', 'ควร', 'จะ', 'มี', 'เป็น', 'คือ', 'ที่', 'ให้', 'ใน', 'ของ', 'และ', 'กับ', 'แล้ว', 'ก็', 'ว่า', 'ไป', 'มา', 'อยู่', 'ขอ', 'ฉัน', 'ผม', 'เรา', 'คน', 'ๆ', 'หน่อย', 'เลย', 'อยาก', 'ถาม', 'the', 'a', 'is', 'to', 'of']);
const cut = new Intl.Segmenter('th', { granularity: 'word' });
const wordsOf = (text: string): string[] => [...new Set([...cut.segment(text.toLowerCase())].filter((s) => s.isWordLike).map((s) => s.segment).filter((w) => w.length > 1 && !EMPTY.has(w) && !/^\d+$/.test(w)))];

const block = (prompt: string, name: string): string => [...prompt.matchAll(new RegExp(`<${name}(?: [^>]*)?>\\n([\\s\\S]*?)\\n</${name}>`, 'g'))].map((m) => m[1]).join('\n');
type Line = { note: string; text: string; clause: string };
/** the lines of the notes: "## name" (reply workflow), "[name] text" (one clause a line) or "[[name]]" on a line of its own (made.ts) */
function linesOf(notes: string): Line[] {
  let note = '';
  return notes.split('\n').flatMap((raw): Line[] => {
    const head = /^(?:## (.+)|\[\[(.+)\]\])$/.exec(raw.trim()), clause = /^\[([^\]]+)\] (.+)$/.exec(raw.trim());
    if (head) { note = head[1] ?? head[2]; return []; }
    if (clause) return [{ note: clause[1], text: clause[2], clause: clause[1] }];
    const text = raw.replace(/^\s*(?:[-*]|\d+\.)\s*/, '').replaceAll('**', '').replace(/\[\[([^\]]+)\]\]/g, '$1').trim();
    return !text || text.startsWith('#') || text === 'ข้อมูลสมมติ' ? [] : [{ note, text, clause: '' }];
  });
}
/** the words of a question that say what it is about. "กี่วัน", "กี่บาท": the unit that is asked for says nothing of it */
const subjectOf = (question: string): string[] => wordsOf(question.replace(/กี่\s*[\u0E01-\u0E4E]{2,5}/g, ' '));
/** which words it looked for in the notes, and which of them stand in one */
const lookedFor = (question: string, lines: Line[]): { word: string; there: boolean }[] => { const all = lines.map((l) => `${l.note} ${l.text}`.toLowerCase()); return subjectOf(question).slice(0, 12).map((word) => ({ word, there: all.some((t) => t.includes(word)) })); };
/** the lines a question is about, best first; none when the notes do not speak of it: a word no note has weighs as much as the rarest one that some have */
function about(question: string, lines: Line[]): Line[] {
  const asked = subjectOf(question), all = lines.map((l) => { const text = `${l.note} ${l.text}`.toLowerCase(); return { text, words: new Set([...cut.segment(text)].map((s) => s.segment)) }; });
  if (!asked.length || !all.length) return [];
  // a short word must stand as a word of its own ("ยา" is not in "ยาว"); a longer one may be part of another
  const has = (at: (typeof all)[number], w: string) => at.words.has(w) || ([...w].length > 3 && at.text.includes(w)), rare = 1 + Math.log(all.length);
  const weight = new Map(asked.map((w) => { const n = all.filter((t) => has(t, w)).length; return [w, n ? 1 + Math.log(all.length / n) : 0] as const; })), total = asked.reduce((n, w) => n + (weight.get(w) || rare), 0);
  const scored = lines.map((line, i) => ({ line, i, score: asked.reduce((n, w) => n + (has(all[i], w) ? weight.get(w)! * (line.note.toLowerCase().includes(w) ? 1.5 : 1) : 0), 0) })).sort((x, y) => y.score - x.score || x.i - y.i), best = scored[0];
  if (best.score / total < KNOWS) return [];
  return scored.filter((s) => s.score >= best.score * 0.75).slice(0, 3).sort((x, y) => x.i - y.i).map((s) => s.line);
}
const short = (text: string, most = 240): string => { const one = text.replace(/\s+/g, ' ').trim(); return [...one].length > most ? `${[...one].slice(0, most - 1).join('')}…` : one; };

function answer(request: AskRequest): Record<string, unknown> {
  const { prompt, purpose } = request, input = block(prompt, 'input') || block(prompt, 'customer'), work = block(prompt, 'work'), notes = linesOf(block(prompt, 'notes') || block(prompt, 'policy'));
  const asked = input.replace(/^\[[^\]\n]*\]:? ?/gm, ''), found = about(asked, notes);
  switch (purpose) {
    case 'judge': return { result: 'not judged', reason: 'ตัวแทนในเครื่องไม่ตัดสิน ต้องให้ AI จริงหรือคนอ่าน' };
    case 'risk': return { risk: 'high', reason: 'ตัวแทนในเครื่องไม่ตัดสิน จึงไปทางเข้มไว้ก่อน' };
    case 'step-sort': return { marks: [], reason: 'ตัวแทนในเครื่องไม่ตัดสิน' };
    case 'step-ask': return { questions: [] };
    case 'draft-cited': return { sentences: [{ text: HEAD, source: '' }, ...(found.length ? found : notes.slice(0, 1)).map((l) => ({ text: l.text, source: l.clause }))] };
    // ----- M5 -----
    case 'architect': return standInArchitect(prompt, block);
    case 'architect-change': return standInChange(prompt, block);
    case 'propose': return standInProposals(prompt, block);
    case 'group': return standInGroups(prompt, block);
    // ----- the Playground of the app's owner (appAgents/tries.ts): the notes stand under "### project/name" -----
    case 'brain-ask': { const all = linesOf(block(prompt, 'notes').replace(/^### /gm, '## ')), hit = about(block(prompt, 'question'), all), from = [...new Set(hit.map((l) => l.note))]; return hit.length ? { answer: `${HEAD} ${hit.map((l) => l.text).join(' ')}`, usedNotes: from, found: true } : { answer: '', usedNotes: [], found: false }; }
    case 'brain-quiz': { const all = linesOf(block(prompt, 'notes').replace(/^### /gm, '## ')), from = all[0]?.note ?? ''; return { question: `${HEAD} โน้ต “${from.split('/').at(-1)}” บอกอะไรบ้าง`, keyPoints: all.filter((l) => l.note === from).slice(0, 3).map((l) => l.text), usedNotes: from ? [from] : [] }; }
    case 'brain-grade': return { verdict: 'not judged', right: [], missing: [], wrong: [], usedNotes: [] };
    case 'slot-ask': case 'slot-brain': case 'slot-layout': case 'slot-write': case 'slot-cases': case 'slot-check': return standInSlot(purpose, prompt, block);
    case 'english': return { english: '', thai: '' };
    case 'bare':
    case 'draft': return { answer: `${HEAD} ${(found.length ? found : notes.slice(0, 1)).map((l) => l.text).join(' ')}` };
    default: {
      const facts = block(prompt, 'facts'); // what tools found stands line by line, as a real answer is told to keep it
      if (facts && !notes.length) return { known: true, answer: `${HEAD}\n${facts}\nสรุป: ${short(asked.replace(/\n/g, ' '), 120)}`, notes: [] };
      if (!notes.length) return { known: true, answer: `${HEAD} ${short(work || asked)}`, notes: [] };
      const numbers = [...new Set(asked.match(/(?<![\d-])[1-9]\d{4,7}(?![\d-])/g) ?? [])]; // an order number is said back, as a real answer would; never a phone
      return found.length ? { known: true, answer: `${HEAD} ${found.map((l) => l.text).join(' ')}${numbers.length ? ` (เลขที่ให้มา ${numbers.join(', ')})` : ''}`, notes: [...new Set(found.map((l) => l.note))] } : { known: false, answer: '', notes: [], looked: lookedFor(asked, notes) }; // looked: for the pages, which say why it found nothing (evals.ts)
    }
  }
}

export const standInProvider = (): Provider => ({
  id: 'stand-in',
  status: async () => ({ ok: true }),
  ask: async (request) => ({ answer: answer(request), tokensIn: 0, tokensOut: 0, ms: 0, mode: 'stand-in', brand: request.route?.brand ?? 'claude', model: 'stand-in', effort: '', note: 'ตัวแทนในเครื่อง ไม่ได้เรียก AI', command: '' }),
});
