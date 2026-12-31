// How the project stands now, read by code for the Architect (<now>): what lacks and why, the notes and Skills with their words, what was tested and run. It names nothing that is not there, and writes nothing.
import type { User } from '../auth.ts';
import { FILE_KINDS } from '../architect/means.ts';
import { listNotes, noteBody } from '../brain.ts';
import type { Context } from '../context.ts';
import { skillsPage } from '../quality/library.ts';
import { takes } from './meant.ts';
import { wrongIn } from './tests.ts';
import { wordRows } from './words.ts';

type Item = Record<string, any>;
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), cut = (x: unknown, most: number): string => { const t = String(x ?? '').trim(); return t.length > most ? `${t.slice(0, most)} … (cut)` : t; };
const said = (x: unknown): string => cut(typeof x === 'string' ? x : JSON.stringify(x) ?? 'nothing', 160);
/** what differs between what two rounds ran, part by part, from the version and the cases each of them kept */
function between(a: Item, b: Item): string[] {
  const parts = (r: Item) => ({ step: list(r.version?.flow?.steps), input: list(r.version?.form?.fields ?? r.version?.fields), 'test case': list(r.held) }), x = parts(a) as Record<string, Item[]>, y = parts(b) as Record<string, Item[]>;
  return Object.keys(x).flatMap((what) => [...x[what].filter((o) => !y[what].some((n) => n.id === o.id)).map((o) => `${what} “${o.name}” was taken away`), ...y[what].flatMap((n) => {
    const o = x[what].find((q) => q.id === n.id); if (!o) return [`${what} “${n.name}” was added`];
    const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => !['id', 'at', 'thai', 'files'].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k])); return keys.length ? [`${what} “${n.name}”: ${keys.map((k) => `${k} was ${said(o[k])}, became ${said(n[k])}`).join('; ')}`] : [];
  })]);
}
/** the last rounds of whole cases, newest first, each with what it ran, which cases failed in it, and what was changed since the round before it: a question about an older one is answered from that very round */
function roundsTold(context: Context, names: Map<string, string>): string {
  const rows = context.db.prepare('SELECT id, at, state, revision, saved, version FROM studio_tests WHERE project = ? AND step IS NULL ORDER BY at DESC, rowid DESC LIMIT 5').all(context.project.id) as Item[];
  const all = rows.map((r) => { const cases = context.db.prepare('SELECT held, ok FROM studio_test_cases WHERE run = ? ORDER BY n').all(r.id) as Item[]; let version: Item = {}; try { version = JSON.parse(r.version); } catch { /* a round without its version is told without it */ } return { ...r, version, held: cases.map((c) => JSON.parse(c.held)), right: cases.filter((c) => c.ok === 1).length, of: cases.length } as Item; });
  return all.slice(0, 4).map((r, i) => {
    const wrong = wrongIn(context, r.id), was = all[i + 1], diff = was ? between(was, r) : [];
    return [`ROUND ${i === 0 ? '1, the latest' : i === 1 ? '2, the round before the latest' : i + 1}: ${r.id}, ${r.at}, of ${r.saved ? `saved version V${r.saved}` : `draft revision ${r.revision}`}, ${r.state}, ${r.right} of ${r.of} right.`,
      wrong.length ? `Failed in it:\n${wrong.slice(0, 12).map((c) => `- ${c.id} “${c.name}”${c.step ? `, stopped at "${names.get(c.step) ?? c.step}"` : ''}: ${cut(String(c.why ?? '').replace(/\s+/g, ' '), 300)}`).join('\n')}` : r.state === 'done' ? 'No case failed in it.' : 'It has not ended.',
      was ? `Changed between round ${i + 2} and this one: ${diff.length ? cut(diff.join('\n- ').replace(/^/, '\n- '), 1500) : 'nothing in the steps, inputs or cases'}` : 'No older round is kept to hold it against.'].join('\n');
  }).join('\n\n');
}
/** row: the project as GET /api/studio/world gives it. about: the step the person looks at */
export function factsOf(context: Context, _user: User, row: Item, about: string | null): string {
  const names = new Map(list(row.draft?.steps).map((s) => [s.id, s.name])), lacks = list(row.lacks), words = wordRows(context) as Item[];
  const notes = listNotes(context.project.brainDir).map((n) => `Note “${n.name}”: ${cut(noteBody(n.text), 1200)}`), drafts = words.map((w) => `${w.kind === 'skill' ? 'Skill' : 'Note'} “${w.name}” (waits for a person's approval, so no run reads it yet): ${cut(w.content, 1200)}`);
  const skills = list((skillsPage(context) as Item).skills).map((s) => `Skill “${s.name}”: ${cut(list(s.versions).at(-1)?.text, 1200)}`);
  const line = (r: Item): string => `- [${r.blocks ? 'must be mended' : 'open'}]${r.step ? ` step "${names.get(r.step) ?? r.step}" (${r.step})` : ''} ${r.code ?? r.kind}: ${cut(r.text, 500)}`;
  const reads = (id: string): string => list(row.draft?.steps).filter((s) => [s.from, ...Object.values(s.with ?? {})].includes(`field:${id}`)).map((s) => `“${s.name}”${s.tool ? ` with ${s.tool}` : ''}`).join(', ') || 'no step by a line of its own';
  const files = list(row.draft?.fields).filter((f) => f.kind === 'file').map((f) => `- “${f.name}” takes ${takes(f, row.draft) ?? 'no kind that was named'}${f.accept ? '' : ', which this form cannot take in: no file kind of the app is set'}. Read by ${reads(f.id)}.`), here = list(row.tools).filter((t) => !String(t.id).includes('wanted:')), missing = list(row.tools).filter((t) => String(t.id).includes('wanted:'));
  const round = list(row.tests)[0], runs = list(row.ran?.rows).slice(0, 3);
  return [
    `REVISION: ${row.print}`,
    about ? `THE PERSON LOOKS AT: ${names.get(about) ?? about} (${about})` : null,
    `VALIDATION, read by code from this revision:\n${lacks.length ? lacks.map(line).join('\n') : '- nothing lacks'}`,
    `APPROVERS: ${list(row.draft?.steps).filter((s) => s.kind === 'gate').map((s) => { const who = row.canvas?.steps?.[s.id]?.who; return `"${s.name}": ${who === undefined ? 'nobody is named' : who === row.owner ? 'the project owner' : row.approvers?.[who] ?? 'a member'}`; }).join(' · ') || 'no approval step'}`,
    `NOTES AND SKILLS:\n${[...notes, ...skills, ...drafts].join('\n').slice(0, 10_000) || 'none'}`,
    `LAST TEST ROUND: ${round ? cut(JSON.stringify({ id: round.id, at: round.at, state: round.state, verdict: round.verdict, right: round.right, of: round.of, ofAnOlderDraft: round.old, failedAt: names.get(round.failed) ?? round.failed ?? null, why: round.why }), 900) : 'no test was ever run'}`,
    round?.verdict === 'fail' ? `FAILED CASES OF THAT ROUND:\n${wrongIn(context, round.id).map((c) => `- ${c.id} “${c.name}”${c.step ? `, stopped at "${names.get(c.step) ?? c.step}"` : ''}: ${cut(String(c.why ?? '').replace(/\s+/g, ' '), 400)}`).join('\n')}` : null,
    `FILES: a form takes ${FILE_KINDS.join(', ')} and no other kind (no PDF, no Word, no e-mail). Nothing here reads a kind that is not named.${files.length ? `\n${files.join('\n')}` : ''}`,
    `TOOLS THAT ARE HERE, and there is no other: ${here.map((t) => t.name).join(', ') || 'none'}.${missing.length ? ` Asked for and made by nobody, so a step with one cannot run: ${missing.map((t) => t.name).join(', ')}.` : ''}`,
    roundsTold(context, names) || null,
    `LAST RUNS: ${runs.length ? cut(JSON.stringify(runs), 900) : 'the workflow was never run'}`,
  ].filter(Boolean).join('\n\n');
}
