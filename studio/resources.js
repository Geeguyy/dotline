// The one catalogue of Brain, Skill and Tool (RESOURCES.md): every screen reads items and references through this module and
// never looks into the stores itself. Rows live in d.tools, d.skills, d.brain. A saved version never changes; a reference pins a
// version ({ kind, id, version, section? }, written tool:transcript@1.0.2, skill:video-wording-cleanup@1#rules, brain:protected-pauses@2).
// No DOM here: tested without a browser.

import { sectionText } from './brain/markdown.js';
import { w } from './words.js';

export const KINDS = ['tool', 'skill', 'brain', 'file'];
const STORE = { tool: 'tools', skill: 'skills', brain: 'brain', file: 'files' };
export const STATUS = { tool: ['proposed', 'built', 'approved', 'off'], skill: ['draft', 'approved', 'retired'], brain: ['draft', 'proposed', 'approved', 'rejected', 'revoked', 'archived'], file: ['approved', 'archived'] };
// later checkpoints that give each kind its own page
export const PAGE_CP = { tool: 'tools', skill: 'skills', brain: 'brain' };

/** may a step use it now: approved by a person, or there on the server without an approval (live), which is said as what it is */
export const toolOk = (t) => t?.status === 'approved' || t?.here === true;
export const toolWord = (t) => t.stands ?? w(`res.status.${t.status}`);

export const storeOf = (d, kind) => d[STORE[kind]] ?? {};
export const itemOf = (d, kind, id) => storeOf(d, kind)[id] ?? null;
export function catalogue(d, kinds = KINDS) {
  return kinds.flatMap((k) => Object.values(storeOf(d, k)).map((it) => ({ ...it, kind: k })));
}

// versions are compared as numbers part by part (1.0.10 after 1.0.9)
export function cmpV(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}
export const versionsOf = (it) => [...(it?.versions ?? [])].sort((a, b) => cmpV(a.v, b.v));
export const latestOf = (it) => versionsOf(it).at(-1) ?? null;

// ---------- references ----------
export function refText(ref) {
  if (!ref) return '';
  return `${ref.kind}:${ref.id}${ref.version != null ? `@${ref.version}` : ''}${ref.section ? `#${ref.section}` : ''}`;
}
export function parseRef(s) {
  const m = /^(tool|skill|brain|file):([\w.-]+?)(?:@([\w.]+))?(?:#([^\s#]+))?$/.exec(s ?? '');
  return m ? { kind: m[1], id: m[2], version: m[3] ?? null, ...(m[4] ? { section: m[4] } : {}) } : null;
}
export const ref = (kind, id, version = null, section) => ({ kind, id, version, ...(section ? { section } : {}) });

// may this person read the item? a company item of another company is only named as restricted
// an item a step of this project may bind: the platform's, its own company's, its own
export function fits(it, p) {
  const sc = it?.scope ?? { level: 'platform' };
  if (sc.level === 'company') return sc.id === p.company;
  if (sc.level === 'project') return sc.id === p.id;
  return true;
}

export function canRead(d, it, project) {
  if (!it || (it.readers && !it.readers.includes(d.me))) return false; // a note may name who reads it
  const sc = it.scope ?? { level: 'platform' };
  if (sc.level === 'platform') return true;
  if (sc.level === 'company') return (d.people?.[d.me]?.companies ?? []).includes(sc.id);
  if (sc.level === 'project') { const p = d.projects?.[sc.id]; return !!p && (d.people?.[d.me]?.companies ?? []).includes(p.company); }
  return true;
}

// what a reference points at: the item, the version it pins, its content (or the one section asked for)
export function resolve(d, r, { project } = {}) {
  if (!r) return { ok: false, why: 'none' };
  const it = itemOf(d, r.kind, r.id);
  if (!it) return { ok: false, why: 'missing', ref: r };
  if (!canRead(d, it, project)) return { ok: true, restricted: true, item: { id: it.id, kind: r.kind, name: it.name, scope: it.scope }, ref: r };
  if (!versionsOf(it).length && it.draft) return { ok: true, item: it, version: null, content: it.draft.content ?? '', proposed: true, ref: r }; // words that wait for an approval: the step holds their first version already
  if (r.version == null) {
    // only an item that has no version yet may be referred to without one (a proposed tool)
    if (versionsOf(it).length) return { ok: false, why: 'noVersion', item: it, ref: r };
    return { ok: true, item: it, version: null, proposed: true, ref: r };
  }
  const v = (it.versions ?? []).find((x) => String(x.v) === String(r.version));
  if (!v) return { ok: false, why: 'noSuchVersion', item: it, ref: r };
  let content = v.content ?? '';
  if (r.section && ['brain', 'file'].includes(r.kind)) {
    content = sectionText(content, r.section);
    if (content == null) return { ok: false, why: 'noSuchSection', item: it, version: v, ref: r };
  }
  if (r.section && r.kind === 'skill') {
    const sec = sectionsOf(content).find((s) => s.id === r.section);
    if (!sec) return { ok: false, why: 'noSuchSection', item: it, version: v, ref: r };
    content = sec.text;
  }
  return { ok: true, item: it, version: v, content, ref: r };
}

// the sections of a skill's text: one per heading of level 2 (## Rules → rules)
export function sectionsOf(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? '').split('\n')) {
    const m = /^##\s+(.+)$/.exec(line);
    if (m) { cur = { id: m[1].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), title: m[1].trim(), lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return out.map((s) => ({ id: s.id, title: s.title, text: `## ${s.title}\n${s.lines.join('\n')}`.trim() }));
}

export function newerThan(d, r) {
  const it = itemOf(d, r?.kind, r?.id);
  const last = r?.kind === 'tool' ? latestOf(it) : versionsOf(it).findLast((v) => v.approval && !v.revoked); // only what a person approved is offered
  if (!last || r.version == null) return null;
  return cmpV(last.v, r.version) > 0 ? last : null;
}

// the difference between the pinned version and another, line by line, said first
export function diffOf(d, r, toVersion) {
  const it = itemOf(d, r.kind, r.id);
  const from = it?.versions?.find((x) => String(x.v) === String(r.version));
  const to = it?.versions?.find((x) => String(x.v) === String(toVersion));
  if (!from || !to) return null;
  return { from, to, ...lineDiff(from.content, to.content), change: to.change };
}
export function lineDiff(was, now) {
  const a = String(was ?? '').split('\n'), b = String(now ?? '').split('\n');
  // longest common subsequence: lines kept, taken away, added
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const lines = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { lines.push({ op: ' ', text: a[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) lines.push({ op: '-', text: a[i++] });
    else lines.push({ op: '+', text: b[j++] });
  }
  while (i < n) lines.push({ op: '-', text: a[i++] });
  while (j < m) lines.push({ op: '+', text: b[j++] });
  return { lines, added: lines.filter((x) => x.op === '+').length, removed: lines.filter((x) => x.op === '-').length };
}

// ---------- what a step holds ----------
// 'touchstone': the app itself. A kept drawing says it by this word (the app's older name), so the word stays
const EXECUTOR = { input: 'touchstone', file: 'touchstone', code: 'touchstone', tool: 'touchstone', branch: 'touchstone', output: 'touchstone', agent: 'external', capability: 'external', check: 'touchstone', human: 'person' };
export const EXECUTORS = ['touchstone', 'external', 'runtime-ai', 'person'];
export const executorOf = (n) => n.executor ?? EXECUTOR[n.type] ?? 'touchstone';
// the tools of a step: tools[] when it has them; a step of before (node.tool only) gets its tool at the registry's version
export function toolsOf(d, n) {
  if (Array.isArray(n.tools)) return n.tools;
  if (!n.tool) return [];
  const it = d.tools?.[n.tool];
  return [ref('tool', n.tool, it?.version ?? null)];
}
export function bindingsOf(d, n) {
  return {
    executor: executorOf(n),
    skill: n.skill ?? null,
    brain: n.brain ?? [],
    tools: toolsOf(d, n),
    checks: n.checks ?? [],
    approval: n.type === 'human' ? { who: n.who ?? null, for: n.approvalFor ?? null } : null,
  };
}
export const refsOf = (d, n) => { const b = bindingsOf(d, n); return [...(b.skill ? [b.skill] : []), ...b.brain, ...b.tools]; };

// where an item is used: every project, step and pinned version, computed from the graphs each time
export function usedBy(d, kind, id) {
  const out = [], own = d.live ? (kind === 'skill' ? d.skills : kind === 'brain' ? d.brain : null)?.[id]?.scope : null; // the server gives ids project by project: the same id in another project is another thing
  for (const p of Object.values(d.projects ?? {})) {
    if (own?.level === 'project' && own.id !== p.id) continue;
    const g = d.graphs?.[p.graph];
    for (const n of g?.nodes ?? []) for (const r of refsOf(d, n)) if (r.kind === kind && r.id === id) out.push({ project: p.id, projectName: p.name, step: n.id, stepName: n.name, version: r.version, section: r.section ?? null });
  }
  for (const v of Object.values(d.agentLib ?? {}).flatMap((a) => a.versions.map((x) => ({ a, x })))) {
    if (kind === 'skill' && v.x.skills?.includes(id)) out.push({ agent: v.a.id, agentName: v.a.name, version: v.x.v });
  }
  return out;
}

// ---------- old saved demo data and the seed write through these ----------
export function addFact(d, project, fact) {
  d.brain ??= {};
  d.brain[fact.id] = {
    id: fact.id, kind: 'brain', type: 'fact', name: fact.text, scope: { level: 'project', id: project }, owner: fact.by, status: 'approved', tags: [],
    source: { kind: 'message', thread: fact.thread, msg: fact.msg, by: fact.by, at: fact.at },
    versions: [{ v: '1', at: fact.at, by: fact.by, change: 'Kept from a message', content: fact.text, approval: { by: fact.by, at: fact.at } }],
  };
}
// the facts of a project in the Playground's own shape (id, text, thread, msg, by, at), read from the Brain
export function factsOf(d, project) {
  return Object.values(d.brain ?? {}).filter((b) => b.type === 'fact' && b.scope?.level === 'project' && b.scope.id === project)
    .map((b) => ({ id: b.id, text: latestOf(b)?.content ?? b.name, thread: b.source?.thread, msg: b.source?.msg, by: b.source?.by, at: b.source?.at, ok: b.status === 'approved' }));
}
export const allFacts = (d) => Object.keys(d.projects ?? {}).flatMap((p) => factsOf(d, p));
// a skill an agent version carries, in the Setup's shape (name, version, text): its newest version
export function agentSkill(d, id) {
  const it = d.skills?.[id];
  const v = latestOf(it);
  return it ? { name: it.name, version: v?.v ?? '', text: v?.content ?? '' } : { name: id, version: '', text: '' };
}
// a project's skill imported from a SKILL.md (the start page shows it): its file name, version and text
export function projectSkill(d, p) {
  const r = parseRef(p.thread?.skillRef ?? '');
  if (!r) return null;
  const res = resolve(d, r);
  return res.ok ? { ref: r, name: p.thread.skillName ?? res.item.name, text: res.content, item: res.item } : null;
}
export function skillFromFile(d, { id, project, name, fileName, text, by, at }) {
  d.skills ??= {};
  d.skills[id] = { id, kind: 'skill', name, scope: { level: 'project', id: project }, owner: by, status: 'draft', source: { kind: 'file', file: fileName, by, at }, versions: [{ v: '1', at, by, change: `Imported from ${fileName}`, content: text, approval: null }] };
  return `skill:${id}@1`;
}
