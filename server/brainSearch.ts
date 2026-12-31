// Finds the notes a question is about, by code, before any AI is asked.
// SQLite FTS5 with the trigram tokenizer: it indexes every 3 letters, so it finds words inside Thai text
// that has no spaces between words. The index is built in memory for each search: with a few dozen notes
// that takes under a millisecond and can never be out of date.
import { DatabaseSync } from 'node:sqlite';
import type { Note } from './brain.ts';

export type Hit = { name: string; reason: 'found' | 'linked'; coverage: number; from?: string };

// question words that say nothing about the topic; removed before searching
const QUESTION_WORDS = [
  'ต้องทำยังไง', 'ทำยังไง', 'ยังไง', 'อย่างไร', 'ได้ไหม', 'ไหม', 'หรือเปล่า', 'หรือไม่', 'ทำไม', 'อะไร', 'เท่าไร', 'เท่าไหร่',
  'เมื่อไหร่', 'เมื่อไร', 'ที่ไหน', 'ครับ', 'ค่ะ', 'คะ', 'นะ', 'ต้อง', 'ควร', 'บ้าง', 'มี', 'คือ', 'ร้าน', 'ระบบ',
];

const MIN_COVERAGE = 0.5;
const MAX_FOUND = 3;
const MAX_SENT = 6;

/** the 3-letter pieces of the question, after question words are taken out */
export function searchTerms(question: string): string[] {
  let text = question.toLowerCase();
  for (const word of [...QUESTION_WORDS].sort((a, b) => b.length - a.length)) text = text.replaceAll(word, ' ');
  const terms = new Set<string>();
  for (const chunk of text.split(/[\s.,!?()"'“”:;/\\[\]{}<>-]+/).filter(Boolean)) {
    const letters = [...chunk];
    if (letters.length < 3) continue;
    for (let i = 0; i + 3 <= letters.length; i++) terms.add(letters.slice(i, i + 3).join(''));
  }
  return [...terms];
}

export function searchNotes(notes: Note[], question: string): { terms: string[]; hits: Hit[] } {
  const terms = searchTerms(question);
  if (!terms.length) return { terms, hits: [] };
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE VIRTUAL TABLE notes USING fts5(name, body, tokenize = 'trigram')`);
    const insert = db.prepare('INSERT INTO notes (name, body) VALUES (?, ?)');
    for (const note of notes) insert.run(note.name, note.body);
    // each piece is quoted so FTS5 reads it as text, never as its own query words
    const query = terms.map((t) => `"${t.replaceAll('"', '""')}"`).join(' OR ');
    const candidates = db.prepare('SELECT name, body FROM notes WHERE notes MATCH ? ORDER BY bm25(notes) LIMIT 10').all(query) as { name: string; body: string }[];
    // FTS5 finds notes that share any piece; keep only those that share most of them
    // a note whose name matches the question comes first: "ของแตก" should open "ของแตกระหว่างส่ง", not a note that mentions it
    const share = (text: string) => terms.filter((t) => text.toLowerCase().includes(t)).length / terms.length;
    const found = candidates
      .map((c) => ({ name: c.name, coverage: share(`${c.name} ${c.body}`), inName: share(c.name) }))
      .filter((c) => c.coverage >= MIN_COVERAGE)
      .sort((a, b) => b.inName + b.coverage - (a.inName + a.coverage))
      .slice(0, MAX_FOUND)
      .map((c): Hit => ({ name: c.name, reason: 'found', coverage: round(c.coverage) }));
    return { terms, hits: [...found, ...followLinks(notes, found)].slice(0, MAX_SENT) };
  } finally {
    db.close();
  }
}

/** one step along [[links]], both ways: a note about broken goods brings the refund note with it */
function followLinks(notes: Note[], found: Hit[]): Hit[] {
  const have = new Set(found.map((h) => h.name));
  const out: Hit[] = [];
  for (const hit of found) {
    const note = notes.find((n) => n.name === hit.name);
    const neighbours = [...(note?.links ?? []), ...notes.filter((n) => n.links.includes(hit.name)).map((n) => n.name)];
    for (const name of neighbours) {
      if (have.has(name) || !notes.some((n) => n.name === name)) continue;
      have.add(name);
      out.push({ name, reason: 'linked', coverage: 0, from: hit.name });
    }
  }
  return out;
}

const round = (n: number): number => Math.round(n * 100) / 100;
