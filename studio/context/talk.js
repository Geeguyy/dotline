// What a talk with the Architect says beside its words, worked out from what the server gave: the title of a thread, the progress, the questions, the few lines of a proposal's card, and the summary of a new workflow. No DOM: tested without a browser.
import { w } from '../words.js';
import '../words.talk.js';

/** a short title: the first sentence, cut at a word, at most 60 characters */
export function shortTitle(text, or = '') {
  const line = String(text ?? '').split('\n').map((x) => x.trim()).find(Boolean) ?? '', one = (/^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line).trim(), all = [...one];
  if (!all.length) return or; if (all.length <= 60) return one;
  const cut = all.slice(0, 59).join(''), at = cut.lastIndexOf(' '); return `${(at > 30 ? cut.slice(0, at) : cut).replace(/[\s,;:]+$/, '')}…`;
}

/** what the server says it does → plain lines, the last one running. The same work twice in a row is one line */
export function progressOf(events, setup = false) {
  const out = [];
  for (const e of events ?? []) { const text = w(setup && e.key === 'read' ? 'tk.do.readFirst' : `tk.do.${e.key}`); if (out.at(-1)?.key === e.key) out.at(-1).state = e.state; else out.push({ key: e.key, text, state: e.state }); }
  if (!out.length) return [{ key: 'start', text: w('tk.start'), state: 'running' }];
  return out.map((x, i) => ({ ...x, state: i === out.length - 1 ? 'running' : 'done' }));
}

const ASKS = /[?？]["”)\]]*$/;
/** the Architect's questions out of its words: { lead, qs: [{ q, options }] }. A line without a question mark before them is what it says first */
export function questionsOf(text) {
  const lines = listed(String(text ?? '').split('\n').map((x) => x.trim()).filter(Boolean)), at = lines.findIndex((x) => ASKS.test(x) || optionsOf(x).length), from = Math.max(0, at);
  return { lead: lines.slice(0, from).join('\n'), qs: lines.slice(from).map((q) => ({ q, options: optionsOf(q) })) };
}
/** choices written as a list under their question are the choices of that question: "Which one?" and then "A) 1", "B) 2" */
const ROW = /^(?:[-*•]|\(?[A-Za-zก-ฮ1-9][.)])\s+(.+)$/;
function listed(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) { let k = i + 1; while (k < lines.length && ROW.test(lines[k]) && !ASKS.test(lines[k])) k++; if (ASKS.test(lines[i]) && k - i > 2 && k - i <= 9) { out.push(`${lines[i]} (${lines.slice(i + 1, k).map((x) => ROW.exec(x)[1].replace(/[()[\]]/g, '').replace(/\s+[/|]\s+/g, ' or ')).join(' / ')})`); i = k - 1; } else out.push(lines[i]); }
  return out;
}
/** does an answer end with a question that has choices */
export const choicesIn = (text) => (questionsOf(text).qs.at(-1)?.options.length ?? 0) > 1;
function optionsOf(q) { const m = /[([]([^()[\]]+)[)\]]\s*[?？]?$/.exec(q), xs = m ? m[1].split(/\s+[/|]\s+/).map((x) => x.trim()).filter(Boolean) : []; return xs.length > 1 ? xs : []; }
/** the answers as one message: each beside its question. null: nothing was answered */
export function answersText(qs, said) {
  const xs = qs.map((x, i) => [x.q, String(said[i] ?? '').trim()]); if (!xs.some(([, a]) => a)) return null;
  return xs.length === 1 ? xs[0][1] : xs.map(([q, a]) => `${q}\n→ ${a || w('tk.q.skipped')}`).join('\n\n');
}

const isIo = (id) => /^(in|out)-/.test(String(id ?? '')), OPS = ['add', 'change', 'remove'], IO = ['input', 'output'];
const some = (key, xs) => (xs.length === 2 ? w(`pr.${key}N`, { n: 2, a: xs[0].name, b: xs[1].name }) : w(`pr.${key}More`, { n: xs.length, a: xs[0].name, b: xs[1].name, m: xs.length - 2 }));
/** the two to four lines a person decides by. it: a proposal as the pages have it */
export function cardLines(it) {
  const x = it.live ?? {}, steps = it.view?.steps ?? (it.changes ?? []).map((c) => ({ op: c.op, id: c.id ?? c.node?.id, name: c.node?.name ?? c.from?.name ?? '', fields: [] })), lines = it.view?.lines ?? [], ios = new Set((it.changes ?? []).filter((c) => IO.includes(c.node?.type)).map((c) => c.id ?? c.node.id)), io = steps.filter((s) => isIo(s.id) || ios.has(s.id)), own = (op) => steps.filter((s) => s.op === op && !io.includes(s)), out = [];
  const add = own('add'), change = own('change'), gone = own('remove');
  if (add.length) out.push(add.length === 1 ? w('pr.add1', { a: add[0].name }) : some('add', add));
  if (gone.length) out.push(gone.length === 1 ? w('pr.remove1', { a: gone[0].name }) : some('remove', gone));
  if (change.length) { const what = change[0].fields.map((f) => w(`ctx.f.${f.k}`).toLowerCase()).join(', '), of = (side) => x[side]?.steps?.find((s) => s.id === change[0].id)?.approver; out.push(change.length > 1 ? some('change', change) : !what && of('after') && !of('before') ? w('pr.approver', { a: change[0].name }) : what ? w('pr.changeWhat', { a: change[0].name, what }) : w('pr.change', { a: change[0].name })); }
  if (io.length) out.push(w('pr.io', { what: [...new Set(io.map((s) => s.name))].slice(0, 3).join(', ') }));
  if (lines.length && !(add.length > 1 || gone.length > 1)) { const l = lines.find((y) => y.op === 'add') ?? lines[0]; out.push(lines.length === 1 || (lines.length <= 3 && l.op === 'add') ? w(l.op === 'add' ? 'pr.line1' : 'pr.unline1', { a: l.from, b: l.to }) : w('pr.lines', { n: lines.length })); }
  if (x.fill?.goal) out.push(w(x.fill.goal.was ? 'pr.goalNew' : 'pr.goal'));
  const notes = x.fill?.words ?? []; if (notes.length) out.push(notes.length === 1 ? w('pr.note1', { a: notes[0].name }) : w('pr.noteN', { n: notes.length }));
  for (const [op, n] of casesOf(x)) if (n) out.push(w(`pr.case.${op}${n === 1 ? '1' : ''}`, { n }));
  if (!out.length) return [w('pr.none')];
  return out.length > 4 ? [...out.slice(0, 3), w('pr.more', { n: out.length - 3 })] : out;
}
function casesOf(x) {
  return x.cases ? OPS.map((op) => [op, x.cases[op]?.length ?? 0]) : [];
}

/** may the draft be tried now, as far as the page knows: nothing stops it, there is a case, and the person owns it */
export const canTry = (d, p) => Boolean(d.live && d.graphs[p.graph]?.nodes.length && p.live.cases > 0 && p.owner === d.me && !p.live.found?.length && !(p.live.lacks ?? []).some((r) => r.blocks || r.code === 'tool-wanted'));

/** the creation that saved itself, as one line about what stands now. null: the project did not begin that way, or was worked on since */
export function madeOf(d, p) {
  if (!d.live || p.live.setup || p.live.tests?.length) return null;
  const all = Object.values(d.threads).filter((t) => t.project === p.id && !t.deleted).flatMap((t) => t.items), done = all.filter((i) => i.type === 'proposal' && i.state === 'applied'), it = done.at(-1);
  if (!it?.live.auto || !d.graphs[p.graph]?.nodes.length) return null;
  const steps = d.graphs[p.graph].nodes.filter((n) => !['input', 'output'].includes(n.type) && !isIo(n.id)), checks = steps.reduce((n, s) => n + (s.checks?.length ?? 0), 0), n = (k, x) => w(`su.${k}${x === 1 ? '1' : 's'}`, { n: x });
  const what = [n('step', steps.length), checks ? n('check', checks) : null, p.live.cases ? n('case', p.live.cases) : w('su.noCases')].filter(Boolean).join(', ');
  return { id: it.id, line: [w('su.sum', { what }), it.live.named?.length ? w('pr.named') : null, w('su.notTested')].filter(Boolean).join(' ') };
}

/** the words Fix with Agent sends about a row that waits for a tool nobody made. null: the row is of another kind */
export function fixOf(d, p, row) {
  if (row?.code !== 'tool-wanted' || !row.step) return null;
  const step = d.graphs[p.graph]?.nodes.find((n) => n.id === row.step)?.name ?? row.step;
  return { project: p.id, about: row.step, words: w('fx.words', { step, why: String(row.text).replace(/^Step “[^”]*”: i/, 'I').replace(/^Step “[^”]*”: /, '') }) };
}

const MD = /^#{1,6}\s|^\s*(?:[-*+]|\d+[.)])\s|^\s*(?:```|~~~)|^>\s|\*\*\S|`[^`\n]+`|\]\((?:https?:|mailto:)|^\s*\|.*\|/m;
/** whether words are written as Markdown, and the same words with their line breaks kept as rows (markdown.js joins two lines to one) */
export const isMarkdown = (text) => MD.test(String(text ?? ''));
export function asRows(text) {
  const out = []; let code = false;
  for (const l of String(text ?? '').split('\n')) { const fence = /^\s*(?:```|~~~)/.test(l), was = out.at(-1); if (!code && !fence && was?.trim() && l.trim() && !/^\s*(?:[-*+]\s|\d+[.)]\s|>|\||```|~~~|#)/.test(l) && !/^\s*(?:\||>)/.test(was) && !/^\s*[-*+\d]/.test(was)) out.push(''); out.push(l); if (fence) code = !code; }
  return out.join('\n');
}
/** the step a person looks at while they write: chosen on the canvas, or open beside the page. null: none */
export function stepInView(d, p, route) {
  const id = route.wf?.step ?? null, n = id && d.graphs[p.graph]?.nodes.find((x) => x.id === id); return n && !IO.includes(n.type) ? { id, name: n.name } : null;
}
