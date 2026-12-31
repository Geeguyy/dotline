// What a round of tests shows, read from its own rows: each case against each thing that was expected of it, and two rounds beside each other. Nothing is judged again and no AI is asked: the verdict of a case is the one
// evals.ts judgeCase gave when it ran. A criterion it did not reach is "not evaluated", never a pass.
import type { MadeCase } from '../publish.ts';
import type { Context } from '../context.ts';
import type { Version } from '../versions.ts';
import { printOf } from '../publish.ts';
import { GAVE, NONE } from '../evals.ts';
import type { Rule } from '../steps/rules.ts';
import { namesOf, ruleWords } from '../../studio/live/map.js';
import { rulesTold, testOf } from './tests.ts';

type Item = Record<string, any>;
export type Criterion = { name: string; expected: string; actual: string; result: 'pass' | 'fail' | 'blocked' | 'not_evaluated'; judge: 'code' | 'ai' | 'person'; evidence: string; simulated: boolean };
const short = (x: unknown, most = 400): string => { const t = String(x ?? ''); return t.length > most ? `${t.slice(0, most)}…` : t; };
/** what a check looked at: of a question to an AI only the text it was to judge, not the orders around it */
const readOf = (input: string): string => /<reply>\n([^]*?)\n<\/reply>/.exec(input)?.[1] ?? input;
const WANT: Record<string, string> = { pass: 'The workflow finishes', reject: 'The workflow stops it', ask: 'The workflow asks back' }, GOT: Record<string, string> = { pass: 'It finished', reject: 'It was stopped', ask: 'It asked back', error: 'It could not be judged' };

export function evaluationOf(context: Context, id: string) {
  const r = testOf(context, id), row = context.db.prepare('SELECT version FROM studio_tests WHERE id = ?').get(id) as { version: string }, version = JSON.parse(row.version) as Version, held = new Map((context.db.prepare('SELECT n, held FROM studio_test_cases WHERE run = ?').all(id) as { n: number; held: string }[]).map((c) => [c.n, JSON.parse(c.held) as MadeCase]));
  const cases = r.cases.map((c) => {
    const h = held.get(c.n)!, steps = r.done.filter((s) => s.n === c.n), kept = c.gave !== null, output = c.gave ?? steps.findLast((s) => s.output && s.kind !== 'check')?.output ?? '', // what was judged; of an older run only what its last step gave
      over = c.state === 'done', criteria: Criterion[] = [], why = c.why ?? '', stopped = over && c.got === 'error';
    const result = (ok: boolean | null): Criterion['result'] => (stopped ? 'blocked' : ok === null ? 'not_evaluated' : ok ? 'pass' : 'fail');
    // what a case wants of the end of the workflow. A word that was missing makes the judge say "reject" of a round that finished; then the end is right and the word is what failed
    const words = h.expect === 'pass' && over && !stopped && c.got === 'reject' && /^(ผลลัพธ์ที่ประกาศไว้ว่างเปล่า|ไม่มีคำว่า|มีคำว่า|ไม่ได้ติดป้าย|ข้อตรวจไม่ผ่าน)/.test(why), reached = over && !stopped && (c.ok === true || words);
    criteria.push({ name: 'How it ends', expected: WANT[h.expect] ?? h.expect, actual: !over ? '' : words ? GOT.pass : GOT[c.got ?? ''] ?? String(c.got), result: result(!over ? null : words || c.ok === true), judge: 'code', evidence: short(c.ok ? '' : words ? '' : why), simulated: false });
    const none = why.startsWith(NONE) ? why.slice(NONE.length).split(' · ')[0] : ''; if (none) criteria.push({ name: 'Declared outputs', expected: 'Each declared output has a value', actual: `Empty: ${none}`, result: result(false), judge: 'code', evidence: short(output, 200), simulated: false });
    const told = [...why.split(` · ${GAVE}`)[0].matchAll(/“([^”]*)”/g)].map((m) => m[1]), low = output.toLowerCase(), plain = (w: string) => !/^(output|field):/i.test(w);
    for (const [list, name] of [[h.must, 'Must contain'], [h.not, 'Must not contain']] as const) for (const w of list) if (h.expect === 'pass') { const there = low.includes(w.toLowerCase()), ok = !reached ? null : c.ok ? true : plain(w) ? (name === 'Must contain' ? there : !there) : !(told.some((x) => w.endsWith(`:${x}`))); criteria.push({ name, expected: w, actual: !reached ? '' : ok === (name === 'Must contain') ? 'There' : 'Not there', result: result(ok), judge: 'code', evidence: short(output, 200), simulated: false }); }
    for (const s of steps.filter((x) => x.kind === 'check' && x.evidence !== 'person')) { // what a person decided there is said apart
      // each rule of the check with what was said of it, in the order they were looked at. One that nobody came to (code had said no already) was not judged
      const rules = ((version.flow?.steps.find((x) => x.id === s.step) as { rules?: (Rule & { critical?: true })[] } | undefined)?.rules ?? []), told = rulesTold(rules, s.output);
      if (told) for (const { rule, ok, said } of told) criteria.push({ name: s.name, expected: `${ruleWords(rule, namesOf(version.form))}${rule.critical ? ' (critical)' : ''}`, actual: said, result: ok === null ? 'not_evaluated' : ok ? 'pass' : 'fail', judge: rule.rule === 'ai-reads' ? 'ai' : 'code', evidence: short(readOf(s.input), 200), simulated: rule.rule === 'ai-reads' && s.evidence === 'simulated' });
      else criteria.push({ name: s.name, expected: 'The check of the workflow lets it through', actual: s.said, result: s.ok === null ? 'not_evaluated' : s.ok ? 'pass' : 'fail', judge: s.evidence === 'code' ? 'code' : 'ai', evidence: short(readOf(s.input), 200), simulated: s.evidence === 'simulated' });
    }
    return { n: c.n, id: c.id, name: c.name, expect: h.expect, ok: c.ok, state: stopped ? 'blocked' : !over ? 'not_evaluated' : c.ok ? 'pass' : 'fail', why, input: h.input, output, output_is: kept ? 'result' : 'last_step', step: c.step, criteria, approvals: steps.filter((s) => s.evidence === 'person').map((s) => ({ step: s.name, by: s.by, said: s.said, at: s.at })), simulated: steps.some((s) => s.evidence === 'simulated') };
  });
  const checks = (version.flow?.steps ?? []).filter((s) => s.kind === 'check').map((s) => { const { name: _, ...x } = s as Item; return x; });
  return { id, at: r.at, by: r.by, via: r.via, state: r.state, verdict: r.verdict, right: r.right, of: r.of, saved: r.saved, version: r.version, revision: r.revision, only: r.only, calls: r.calls, tokens: r.tokens, ms: r.ms, asked: r.asked, cases, judge: 'judgeCase/1', checks: printOf(checks) };
}
/** two rounds side by side: only a case that is the same on both sides is held against itself, and what else differs is said. comparable false: no word about better or worse */
export function compareTests(context: Context, from: string, to: string) {
  const a = evaluationOf(context, from), b = evaluationOf(context, to), kept = (id: string) => new Map((context.db.prepare('SELECT held FROM studio_test_cases WHERE run = ? ORDER BY n').all(id) as { held: string }[]).map((c) => { const h = JSON.parse(c.held) as Item; return [String(h.id), h]; })), ha = kept(from), hb = kept(to), diffs: { code: string; words: string }[] = [];
  const input = (h: Item) => JSON.stringify([h.input, h.message, h.reply ?? null, h.files ?? null]), rubric = (h: Item) => JSON.stringify([h.expect, h.must, h.not, h.mark ?? null]), says = (code: string, words: string) => void diffs.push({ code, words });
  const rows = [...new Set([...ha.keys(), ...hb.keys()])].map((id) => {
    const x = ha.get(id), y = hb.get(id), ca = a.cases.find((c) => c.id === id) ?? null, cb = b.cases.find((c) => c.id === id) ?? null, changed = x && y ? [...(input(x) !== input(y) ? ['input'] : []), ...(rubric(x) !== rubric(y) ? ['criteria'] : [])] : ['missing'];
    return { id, name: String((y ?? x)!.name), from: ca, to: cb, same: !changed.length, changed, outcome: changed.length || !ca || !cb ? 'not_compared' : ca.state === cb.state ? 'same' : cb.state === 'pass' ? 'now_passes' : ca.state === 'pass' ? 'now_fails' : 'changed' };
  });
  const of = (what: string) => rows.filter((r) => r.changed.includes(what)).map((r) => r.id);
  if (of('missing').length) says('cases', `Only one of the two runs has: ${of('missing').join(', ')}`); if (of('input').length) says('input', `What goes in was changed in: ${of('input').join(', ')}`); if (of('criteria').length) says('criteria', `What is expected was changed in: ${of('criteria').join(', ')}`);
  const who = (r: typeof a) => r.asked.map((x: Item) => `${x.provider} ${x.model} ${x.effort}`).sort().join(', '); if (who(a) !== who(b)) says('model', `Other AI: ${who(a) || 'none'} and ${who(b) || 'none'}`);
  if (a.judge !== b.judge) says('evaluator', 'The judge itself is another version.'); if (Boolean(a.only) !== Boolean(b.only) || a.only !== b.only) says('scope', 'One of the two ran a single step, not whole cases.');
  if (a.state !== 'done' || b.state !== 'done') says('unfinished', 'One of the two runs did not finish.'); if (a.cases.some((c) => c.simulated) !== b.cases.some((c) => c.simulated)) says('simulated', 'One of the two was answered by a simulation.');
  const notes = a.checks !== b.checks ? ['The checks inside the workflow differ between the two. That is part of what was changed.'] : [], lean = ({ cases: _, ...r }: typeof a) => r;
  return { from: lean(a), to: lean(b), rows, differences: diffs, notes, comparable: diffs.length === 0, passed: { from: a.right, to: b.right }, of: { from: a.of, to: b.of } };
}
