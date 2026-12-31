// The Architect's draft of a new Build Workflow project, made by code from the Skill that was brought in, and said to be simulated: the
// sample Skill gives the full draft (the same contract as the demo project, with its own test files and cases); any other SKILL.md gives
// a plain one from its own steps, rules and files. Nothing of another project is copied: no case, no file, no name. No DOM.
import { graphs } from '../fixtures/graphs.js';
import { io, loops } from '../fixtures/io.js';
import { videoContract } from '../fixtures/contracts.js';
import { sampleSkill } from '../fixtures/sampleSkill.js';
import { isCritical } from '../workflow/contract.js';
import { parseSkill } from './skillParse.js';

const norm = (t) => String(t).replace(/\r\n/g, '\n').trim();
export const isSampleSkill = (text) => norm(text) === norm(sampleSkill);

// out: { graph: { nodes, edges, groups }, files: { slot: null }, testFiles, proposals, kind: 'media' | 'plain' }
export function draftFromSkill({ project, skill, text, who, whoName }) {
  return isSampleSkill(text) ? fullDraft({ project, skill, who, whoName }) : plainDraft({ project, skill, text, who });
}

function fullDraft({ project, skill, who, whoName }) {
  const g = structuredClone(graphs['g-video']);
  const c = videoContract(skill, { who: whoName });
  for (const n of g.nodes) { Object.assign(n, structuredClone(c[n.id] ?? {}), structuredClone(io['g-video'][n.id] ?? {})); }
  const at = (id) => g.nodes.find((n) => n.id === id);
  at('transcript').purpose = 'Reads the subtitle file of the recording with the time of every line.';
  Object.assign(at('approve'), { who, purpose: `${whoName} watches the cut and approves it before export.` });
  for (const gr of g.groups) Object.assign(gr, structuredClone(loops['g-video'][gr.id] ?? {}));
  const set = (id, name, base, mb, kb) => ({ id, name, files: [{ slot: 'source-video', name: `${base}.mp4`, size: mb }, { slot: 'transcript', name: `${base}.srt`, size: kb }] });
  const from = (id, name, input, expected, files, tags, critical, stay, cut, rule) => ({ id: `${project}-${id}`, project, by: 'agent', name, input, expected, files, tags, critical, stay, cut, why: `From the rule “${rule}”.` });
  return {
    kind: 'media', graph: { nodes: g.nodes, edges: g.edges, groups: g.groups }, files: { 'source-video': null, transcript: null },
    testFiles: [set('kettle-price', 'Kettle video, the price part', 'kettle-price-40s', 19_204_112, 912), set('kettle-quiet', 'Kettle video, a long silence', 'kettle-quiet-45s', 21_880_400, 1_004), set('kettle-takes', 'Kettle video, two takes', 'kettle-takes-50s', 24_310_016, 1_208)],
    proposals: [
      from('p1', 'A stumbled first take', 'The opening line is said twice; the first time the host stumbles.', 'The first take is cut, the second one stays.', 'kettle-takes', ['takes'], false,
        [{ from: 7_000, to: 10_500, what: 'second take' }], [{ from: 3_000, to: 6_500, what: 'first take, stumbles' }], 'A take is “bad” only when a better take of the same line exists'),
      from('p2', 'The pause before the price', 'The host stops for a moment at 0:17, then says “1,290 baht”.', 'The price and the pause before it stay whole; the filler word at 0:05 is cut.', 'kettle-price', ['price', 'pause'], true,
        [{ from: 16_900, to: 18_400, what: 'pause before the price' }, { from: 18_400, to: 20_100, what: '“1,290 baht”' }], [{ from: 5_000, to: 5_500, what: 'filler word' }], 'Never cut inside a protected span'),
      from('p3', 'A long dead silence', 'Nobody speaks and nothing is shown from 0:22 to 0:26.', 'The dead silence is cut; the product name before it stays.', 'kettle-quiet', ['silence'], false,
        [{ from: 8_000, to: 9_200, what: '“Rin kettle”' }], [{ from: 22_000, to: 26_000, what: 'dead silence' }], 'Always keep at least 150 ms of silence around a cut'),
    ],
  };
}

// ---------- any other Skill ----------
const STEPS = /^(steps?|process|procedure|workflow|how|instructions?|what to do)\b/i;
export function stepsOf(text) {
  let title = '', code = false;
  const numbered = [], listed = [];
  for (const raw of norm(text).replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n')) {
    if (/^```/.test(raw.trim())) { code = !code; continue; }
    if (code) continue;
    const hm = /^#{1,4}\s+(.+)$/.exec(raw);
    if (hm) { title = hm[1].trim(); continue; }
    const m = /^\s{0,3}(\d+[.)]|[-*+])\s+(.+)$/.exec(raw);
    if (!m) continue;
    if (/\d/.test(m[1])) numbered.push(m[2].trim()); else if (STEPS.test(title)) listed.push(m[2].trim());
  }
  return (numbered.length ? numbered : listed).slice(0, 12);
}
const plainText = (t) => t.replace(/`|\*\*|__/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
const short = (t, n = 6) => { const x = plainText(t).replace(/[.:;,].*$/, '').split(/\s+/); return x.length > n ? `${x.slice(0, n).join(' ')} …` : x.join(' '); };
const wordsOf = (t) => new Set(plainText(t).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
const CAN = [[/\b(video|clip|footage|mp4)\b/i, 'Work with a video file'], [/\b(audio|recording|voice)\b/i, 'Listen to a recording'], [/\bpdf\b/i, 'Read a PDF'], [/\b(image|photo|picture)s?\b/i, 'Look at a picture'], [/\b(spreadsheet|excel|xlsx|csv)\b/i, 'Read a table file'], [/\b(web|website|browser|url)\b/i, 'Open a web page'], [/\b(e-?mail|slack|calendar)\b/i, 'Reach the mail, chat or calendar it names'], [/\b(database|sql)\b/i, 'Query a database']];

function plainDraft({ project, skill, text, who }) {
  const parsed = parseSkill(text);
  const nodes = [], edges = [];
  const names = new Set();
  const add = (n) => { let name = n.name, k = 2; while (names.has(name.toLowerCase())) name = `${n.name} ${k++}`; names.add(name.toLowerCase()); nodes.push({ ...n, name }); return n.id; };
  const line = (from, to) => edges.push({ id: `e${edges.length + 1}`, from, to });
  let y = 0, k = 0;
  const given = parsed.files.filter((f) => !f.code && !f.output).slice(0, 4);
  const files = {};
  const starts = given.length ? given.map((f, i) => { const slot = `file-${i + 1}`; files[slot] = null; return add({ id: slot, type: 'file', name: f.name.split('/').at(-1), file: slot, x: i, y, purpose: `A file the Skill names: ${f.name}.` }); })
    : [add({ id: 'request', type: 'input', name: 'Request', x: 0, y, purpose: 'What the person asks for, in their own words.' })];
  const said = stepsOf(text);
  let last = starts, asked = false;
  for (const s of said.length ? said : ['Do what the Skill says']) {
    y += 1; k += 1;
    const id = `step-${k}`, human = /\b(approves?|approval|sign[ -]?off)\b/i.test(s);
    if (human) { asked = true; add({ id, type: 'human', name: short(s), who, x: 0, y, purpose: plainText(s), evidence: [{ id: '1', name: 'The decision, with its time', type: 'review', required: true }] }); }
    else { const can = CAN.find(([re]) => re.test(s))?.[1]; add({ id, type: 'agent', name: short(s), x: 0, y, purpose: plainText(s), skill: { ...skill }, ...(can ? { capability: can } : {}), evidence: [{ id: '1', name: `What came out of “${short(s)}”`, type: 'output', required: true }], onFail: 'ask' }); }
    for (const f of last) line(f, id);
    last = [id];
  }
  const work = nodes.filter((n) => n.type === 'agent');
  // every rule becomes a check on the step that shares most words with it, or on the check at the end
  const rest = [];
  for (const r of parsed.constraints) {
    const rw = wordsOf(r.text);
    const best = work.map((n) => ({ n, hit: [...wordsOf(n.purpose)].filter((x) => rw.has(x)).length })).sort((a, b) => b.hit - a.hit)[0];
    const c = { v: 1, text: plainText(r.text), critical: isCritical(r.text), rule: r.text };
    if (best?.hit >= 2) (best.n.checks ??= []).push({ id: `${best.n.id}.c${best.n.checks.length + 1}`, ...c }); else rest.push(c);
  }
  const end = (n) => { y += 1; add({ x: 0, y, ...n }); for (const f of last) line(f, n.id); last = [n.id]; };
  const checks = (rest.length ? rest : [{ v: 1, text: 'Every step handed back what it owes', critical: false }]).map((c, i) => ({ id: `check.c${i + 1}`, ...c }));
  end({ id: 'check', type: 'check', name: 'Check the result', purpose: 'Compares what was handed in with the rules of the Skill.', reads: ['output'], checks });
  if (!asked) end({ id: 'approve', type: 'human', name: 'Approval', who, purpose: 'A person looks at the result before it is handed back.', evidence: [{ id: '1', name: 'The decision, with its time', type: 'review', required: true }] });
  end({ id: 'result', type: 'output', executor: 'external', name: 'Result', purpose: 'Hands back what the Skill is for.', evidence: [{ id: '1', name: 'The final result', type: 'output', required: true }] });
  return {
    kind: 'plain', graph: { nodes, edges, groups: [] }, files,
    testFiles: given.length ? [{ id: 'made-up', name: 'Made-up test files', files: given.map((f, i) => ({ slot: `file-${i + 1}`, name: `made-up-${f.name.split('/').at(-1)}`, size: 2_048 + i * 512 })) }] : undefined,
    proposals: parsed.constraints.slice(0, 5).map((r, i) => ({ id: `${project}-p${i + 1}`, project, by: 'agent', name: short(r.text), input: `A made-up request in which this rule decides: ${plainText(r.text)}`, expected: '', files: given.length ? 'made-up' : undefined, tags: ['rule'], critical: isCritical(r.text), why: `From the rule “${short(r.text, 9)}”.` })),
  };
}
