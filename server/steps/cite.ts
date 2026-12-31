// Which policy each sentence of a draft came from. The AI names a clause for every sentence;
// code then checks that every clause it named is really in the notes this version carries. A made-up clause fails the check.
// A clause is one "- " line of a note. Its name: "นโยบายร้าน: คืนเงิน" when the line starts with **คืนเงิน:**, else "น้ำเสียง ข้อ 2".
export type Clause = { id: string; note: string; text: string };
export type Sentence = { text: string; source: string };
export type CitedSentence = Sentence & { found: boolean; clause: string | null };

export function clausesOf(notes: Record<string, { text: string }>): Clause[] {
  const out: Clause[] = [];
  for (const [note, { text }] of Object.entries(notes)) {
    let n = 0;
    for (const line of text.split('\n')) {
      if (!line.startsWith('- ')) continue;
      n += 1;
      const label = line.match(/^- \*\*(.+?):?\*\*:?\s*/u);
      out.push({ id: label ? `${note}: ${label[1].replace(/:$/, '')}` : `${note} ข้อ ${n}`, note, text: line.slice(2).replaceAll('**', '').trim() });
    }
  }
  return out;
}

/** the policy as the AI sees it when it must cite: one clause per line, its name in brackets */
export const clauseList = (clauses: Clause[]): string => clauses.map((c) => `[${c.id}] ${c.text}`).join('\n');

/** the AI may copy the brackets it saw around a name: "[นโยบายร้าน: คืนเงิน]" names the same clause */
const nameOf = (source: string): string => source.trim().replace(/^\[(.*)\]$/u, '$1').trim();

/** every named clause must exist; a sentence may name none (a greeting, a thank you) and says so */
export function checkCitations(sentences: Sentence[], clauses: Clause[]): { ok: boolean; detail: string; items: CitedSentence[] } {
  const items = sentences.map((s) => {
    const source = nameOf(s.source);
    const clause = clauses.find((c) => c.id === source);
    return { text: s.text, source, found: !source || Boolean(clause), clause: clause?.text ?? null };
  });
  const madeUp = items.filter((i) => !i.found);
  const cited = items.filter((i) => i.clause).length;
  if (!sentences.length) return { ok: false, detail: 'ร่างไม่ได้บอกที่มาของประโยค', items };
  return madeUp.length
    ? { ok: false, detail: `อ้างข้อที่ไม่มีในนโยบาย: ${madeUp.map((i) => `"${i.source}"`).join(', ')}`, items }
    : { ok: true, detail: `${cited} จาก ${items.length} ประโยคอ้างนโยบาย ทุกข้อที่อ้างมีอยู่จริง`, items };
}
