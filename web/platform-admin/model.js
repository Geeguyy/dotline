// What the pages say, worked out from the answers of the server and nothing else. No rule of the server is written here a second time: these only join, count and name. No DOM, so tests read it as it is.
import { change, howMany, nameEn, ROLES, KINDS, say, w } from './words.js';

export const STALE_MS = 24 * 3600_000;
const TEST = /^(?:Made-up Lab|Test Lab)$/;
/** a made-up Lab says so in the name it gives itself; no address is known here */
export const isTestLab = (lab) => TEST.test(lab?.name ?? '');
export const labName = (lab) => (isTestLab(lab) ? w('from.testLab') : lab?.name || w('from.lab'));
/** the three groups, as the server says them of each role: the team that builds a workflow, the agents features share, the ones that make tools */
export const GROUPS = ['build', 'shared', 'beta', 'none'];

export const roleName = (role, own) => ROLES[role]?.[0] ?? nameEn(own ?? role);
export const roleDoes = (role) => ROLES[role]?.[1] ?? '';
export const positionName = (p) => (p.ownName ? nameEn(p.ownName) : KINDS[p.kind]?.[0] ?? nameEn(p.name));

/** the build team of the set in use. While a draft waits the server shows the draft's team only: then the last one read without a draft is used, kept by the number of its set (a set never changes).
    A browser that never read it takes the positions the draft leaves alone, and who the draft's changes say stood in the others; unsure: a position was taken out, and the server does not say who stood there */
export function teamInUse(map, kept) {
  if (!map.draft) return { positions: map.team.positions, unsure: false };
  if (kept && kept.set === map.set.version && kept.at === map.set.at) return { positions: kept.positions, unsure: false };
  const ids = new Map(map.team.positions.flatMap((p) => p.fits ?? []).map((f) => [f.name, f.agent])), words = map.draft.changes.filter((c) => c.team).map((c) => c.words);
  const were = words.flatMap((t) => { const m = /^"(.+)": (.+) รุ่น (\d+) → /.exec(t); return m && ids.has(m[2]) ? [{ id: m[1], kind: 'check', ownName: m[1], off: false, who: { agent: ids.get(m[2]), name: m[2], version: Number(m[3]) } }] : []; });
  return { positions: [...map.team.positions.filter((p) => !p.changed), ...were], unsure: words.some((t) => /^เอา "/.test(t)) };
}
export const slimTeam = (map) => ({ set: map.set.version, at: map.set.at, positions: map.team.positions.map((p) => ({ id: p.id, kind: p.kind, ownName: p.ownName, off: p.off, when: p.when, who: p.who && { agent: p.who.agent, name: p.who.name, version: p.who.version } })) });

/** a result as { text, kind }: kind says who answered. none: never measured, which is not 0 */
export function evidence(e, made = false) {
  const held = e?.held?.done ? [e.held.passed, e.held.done] : null, dev = e?.dev?.of ? [e.dev.passed, e.dev.of] : null, plain = Number.isInteger(e?.passed) && e?.of ? [e.passed, e.of] : null, best = held ?? dev ?? plain;
  if (!best) return { text: w('ev.none'), kind: 'none', held: null, dev: null };
  const say2 = (x) => x && w('ev.of', { a: x[0], b: x[1] });
  return { text: say2(best), kind: made ? 'madeup' : e.real === true ? 'real' : 'simulated', held: say2(held), dev: say2(dev), model: e.model ?? null };
}

/** which thing a row is. The app and the Lab can each have a v1 of the same agent, so the number never names a row alone: ref says number, where it is from and the first 12 of the package hash, such as 1.app or 2.lab.aff50d70f98c */
export const refOf = (r) => `${r.version}.${r.src}${r.sha ? `.${r.sha.slice(0, 12)}` : ''}`;
export const keyOf = (r) => `${r.role}~${r.agent}~${refOf(r)}`;
const twinsOf = (rows, r) => rows.filter((x) => x !== r && x.role === r.role && x.agent === r.agent && x.version === r.version);
/** the version in words: v1, and where it is from when another one has the number too; the hash as well when both are from a Lab */
export function verName(rows, r) { const t = twinsOf(rows, r); return `v${r.version}${t.length ? ` (${w(`from.${r.source}`)}${r.sha && t.some((x) => x.source === r.source) ? `, ${r.sha.slice(0, 8)}` : ''})` : ''}`; }
/** the rows an address may mean: the very ref, else all that fit what it says. An address from before says the number only, and may fit two */
export function rowsAt(rows, said) {
  const exact = rows.filter((r) => refOf(r) === said); if (exact.length) return exact;
  const m = /^(\d+)(?:\.(app|hand|lab)(?:\.([0-9a-f]{6,64}))?)?$/.exec(said ?? '');
  return m ? rows.filter((r) => r.version === Number(m[1]) && (!m[2] || r.src === m[2]) && (!m[3] || (r.sha ?? '').startsWith(m[3]))) : [];
}
const SRC = { code: 'app', hand: 'hand' };
/** every version that is here or in the Lab, one row each, in one state. flags: what is true beside it */
export function registryRows(link, team) {
  const rows = [], labTest = isTestLab(link.link.lab), names = new Map(link.link.catalog.versions.map((v) => [`${v.id}~${v.version}`, v]));
  const inTeam = (agent, version) => (team ?? []).filter((p) => p.who && !p.off && p.who.agent === agent && p.who.version === version);
  for (const r of link.roles) {
    const mine = new Map();
    for (const v of r.installed) {
      const at = inTeam(v.agent, v.version), used = v.inUse || at.length > 0, made = v.link ? isTestLab(v.link.lab) : false;
      const row = { role: r.role, group: r.group, agent: v.agent, version: v.version, name: r.role === v.agent ? roleName(r.role, r.name) : nameEn(names.get(`${v.agent}~${v.version}`)?.name ?? v.agent), state: used ? 'inuse' : v.withdrawn ? 'withdrawn' : v.from === 'lab' ? 'imported' : 'shelf', flags: used && v.withdrawn ? ['withdrawn'] : [], here: true, source: v.from === 'lab' ? (made ? 'testLab' : 'lab') : v.from === 'code' ? 'code' : 'hand', src: SRC[v.from] ?? 'lab', sha: v.packageSha ?? null, approval: v.link?.approval ?? null, evidence: evidence(v.evidence, made), raw: v, lab: null, positions: at.map(positionName) };
      rows.push(row); mine.set(`${v.agent}~${v.version}`, row);
    }
    for (const v of r.lab) {
      const had = mine.get(`${v.id}~${v.version}`);
      if (had && v.here === 'same') { had.lab = v; if (had.evidence.kind === 'none') had.evidence = evidence(v.proof, labTest); continue; } // the very same bytes: a package that carries no number has the one the Lab gives
      rows.push({ role: r.role, group: r.group, agent: v.id, version: v.version, name: r.role === v.id ? roleName(r.role, r.name) : nameEn(names.get(`${v.id}~${v.version}`)?.name ?? v.id), state: v.here === 'other' || (v.here === 'app' && v.status === 'approved') ? 'unfit' : v.status === 'withdrawn' ? 'withdrawn' : v.status === 'approved' ? 'available' : 'unapproved', flags: [], here: false, source: labTest ? 'testLab' : 'lab', src: 'lab', sha: v.packageSha ?? null, approval: v.approval, evidence: evidence(v.proof, labTest), raw: null, lab: v, positions: [] });
    }
  }
  for (const v of link.unknown) { const c = names.get(`${v.id}~${v.version}`); rows.push({ role: v.role, group: 'none', noRole: true, agent: v.id, version: v.version, name: nameEn(c?.name ?? v.id), state: 'unfit', flags: [], here: false, source: labTest ? 'testLab' : 'lab', src: 'lab', sha: c?.package_sha256 ?? null, approval: c?.approval ?? null, evidence: evidence(c?.evidence, labTest), raw: null, lab: { ...v, status: c?.status ?? null, packageSha: c?.package_sha256 ?? null }, positions: [] }); }
  return rows;
}
export const STATES = ['inuse', 'imported', 'shelf', 'available', 'unapproved', 'withdrawn', 'unfit'];
export const inState = (r, s) => !s || s === 'all' || r.state === s || r.flags.includes(s);
/** real: measured with a real AI; simulated: a number, but nobody real answered; none: no number */
export const evKind = (r) => (r.evidence.kind === 'none' ? 'none' : r.evidence.kind === 'real' ? 'real' : 'simulated');
export const filterRows = (rows, { state, q, role, source, ev, group } = {}) => { const t = (q ?? '').trim().toLowerCase(); return rows.filter((r) => inState(r, state) && (!group || group === 'all' || r.group === group) && (!role || r.role === role) && (!source || r.source === source) && (!ev || evKind(r) === ev) && (!t || `${r.name} ${r.agent} ${roleName(r.role)}`.toLowerCase().includes(t))); };

/** the connection in one word: a list older than a day is said, also when the last try went well */
export function linkState(l, now = Date.now()) { return l.state === 'connected' && l.okAt && now - Date.parse(l.okAt) > STALE_MS ? 'stale' : l.state; }
/** does the Lab answer now. lab: that part of the Runtime Health reading. Without one nobody knows: what the last sync said is another fact (syncOf) and never stands in for this one */
export function linkNow(l, lab) {
  if (!l.hasToken) return 'not_connected';
  if (!lab || lab.state === 'unknown') return 'unchecked';
  return ['unreachable', 'unauthorized', 'contract_mismatch', 'bad_data', 'not_connected'].includes(lab.why) ? lab.why : lab.state === 'healthy' ? 'connected' : 'stale';
}
/** the other fact: the last sync that went through, and whether it still counts. old: more than a day ago. failed: a later try brought nothing */
export const syncOf = (l, now = Date.now()) => (!l.okAt ? 'never' : now - Date.parse(l.okAt) > STALE_MS ? 'old' : l.triedAt && l.triedAt !== l.okAt && !['connected', 'not_connected'].includes(l.state) ? 'failed' : 'fresh');
export const linkTone = (s) => (s === 'connected' ? 'good' : s === 'unchecked' ? '' : s === 'stale' || s === 'not_connected' ? 'wait' : 'bad');

export const problemsOf = (map) => [...map.team.positions.flatMap((p) => p.problems.map((x) => ({ at: p.id, name: positionName(p), why: say(x) }))), ...map.team.problems.map((x) => ({ at: null, name: w('map.team'), why: say(x) }))];
export const nodesOf = (map) => map.rows.flatMap((r) => r.nodes);
/** every change of the draft once: a position filled by an unexamined version comes twice from the server, first in words of change, then as unexamined */
export function changesOf(changes) {
  const out = [];
  for (const c of changes) { const x = change(c.words), seen = c.team && c.unexamined ? out.find((o) => o.what === x.what && o.now.endsWith(x.now)) : null; if (seen) { seen.unexamined = true; seen.who = x.now; seen.lab = c.lab ?? null; } else if (c.team && c.unexamined) out.push({ ...x, unexamined: true, who: x.now, stops: null, folded: true, lab: c.lab ?? null }); else out.push({ ...x, unexamined: Boolean(c.unexamined), lab: c.lab ?? null, who: `${x.what === 'Architect' || !c.slot ? x.what : ''} ${x.now}`.trim(), stops: c.stops ? say(c.stops) : null }); }
  // an added position is named with who stands in it
  return out.filter((o, i) => { if (!o.folded) return true; const add = out.find((p, j) => j !== i && p.what === o.what && p.now === 'Added'); if (add) { add.now = `Added: ${o.now}`; add.unexamined = true; add.who = o.now; add.lab = o.lab; return false; } return true; });
}

/** what a real AI showed in the Lab of the very bytes that are here, with the day of the list that says so */
export const labResult = (lab, fmt) => { const x = lab.of.map((o) => w('act.labOf', { a: o.right, b: o.of, what: w(o.kind === 'team' ? 'act.labTeam' : 'act.labAgent', { v: o.version }) })).join(', '); return lab.asOf ? w(lab.old ? 'act.labOld' : 'act.labAt', { x, at: fmt(lab.asOf) }) : x; };

const higher = (rows, role, v) => rows.filter((r) => r.role === role && r.state === 'inuse' && r.version >= v).length > 0;
/** imported versions nobody uses that are newer than the one that works: the newest of each role */
export function readyToUse(rows, unsure = false) { const best = new Map(); for (const r of rows) if (r.state === 'imported' && !(unsure && r.role.startsWith('slot:')) && !higher(rows, r.role, r.version) && (best.get(`${r.role}~${r.agent}`)?.version ?? 0) < r.version) best.set(`${r.role}~${r.agent}`, r); return [...best.values()]; }

const q = encodeURIComponent;
export const url = {
  map: (at) => `#/map${at ? `?at=${q(at)}` : ''}`, agent: (r, v, more = '') => `#/registry/${q(r.role ?? '-')}/${q(r.agent)}${v ? `?v=${r.src ? refOf(r) : v}${more}` : ''}`, registry: (f = {}) => { const s = Object.entries(f).filter(([, v]) => v && v !== 'all').map(([k, v]) => `${k}=${q(v)}`).join('&'); return `#/registry${s ? `?${s}` : ''}`; },
  review: (kind, id, v, sha) => `#/lab/review/${kind}/${q(id)}/${v}${sha ? `?pkg=${sha.slice(0, 12)}` : ''}`, run: (id, b) => `#/runs/${q(id)}${b ? `?with=${q(b)}` : ''}`,
};

/** the context strip: the set, the Lab, the draft, and the last sync. How the app was started is one line in Settings */
export function context(d, fmt, now = Date.now(), lab = null) {
  const { map, link } = d, sync = syncOf(link.link, now), is = linkNow(link.link, lab), n = map.draft ? changesOf(map.draft.changes).length : 0, set = w('ov.setN', { n: map.set.version });
  return [['good', w('strip.set', { x: set }), '#/map'], [linkTone(is), `${link.link.lab && link.link.hasToken ? labName(link.link.lab) : w('strip.lab')}: ${w(`link.${is}`)}`, '#/lab'], [n ? 'wait' : '', n ? w('strip.draft', { n: howMany(n, 'change') }) : w('strip.noDraft'), n ? '#/map?review=1' : '#/map'], [sync === 'fresh' ? 'good' : 'wait', link.link.okAt ? `${w('strip.sync', { at: fmt(link.link.okAt) })}${sync === 'fresh' ? '' : `, ${w(`lab.sy.${sync}`).toLowerCase()}`}` : w('strip.noSync'), '#/lab']];
}
/** the newest run of one version in what the server handed out */
export const lastUse = (runs, r) => (r.here === false ? null : runs?.runs.find((x) => x.agent === r.agent && x.version === r.version) ?? null);
/** when a version last worked, and how closely that is known. at: its newest run · day: its calls, which the server counts by day for the whole agent, so only when no other version was called · within: called in so many days · none: not called in them · nothing: no page of the agent here, and no run */
export function usedAt(runs, r) {
  if (r.here === false) return {}; // a version that is only in the Lab never ran here, whatever ran under the same number
  const run = lastUse(runs, r), page = runs?.calls?.get(r.agent), called = page?.versions.filter((v) => v.sums.calls) ?? [], mine = called.some((v) => v.version === r.version), n = page?.days.length;
  const day = mine && called.length === 1 ? page.days.filter((x) => x.calls).at(-1)?.day ?? null : null;
  if (run && (!day || new Date(run.at).toLocaleDateString('sv-SE') >= day)) return { at: run.at, id: run.id };
  return day ? { day } : mine ? { within: n } : page?.versions.some((v) => v.version === r.version) ? { none: n } : {};
}
/** why an agent has no run of its own: feature agents are only counted, a helper and the Tool Evaluator work inside the run of another */
export const traceless = (id) => (['architect', 'tool-builder'].includes(id) ? null : id === 'tool-evaluator' ? 'inBuilder' : ROLES[id] ? 'counts' : 'inTeam');
/** the set a run took its agents from: its number, or why there is none. the server keeps it since `since`, so a run without one before that is not recorded, and an owner's try without one after that was on a draft or on a version chosen by hand */
export const setOfRun = (r, since) => (r.set ? { n: r.set } : r.team ? { n: r.team } : r.where === 'playground' && since && r.at >= since ? { other: true } : {});
/** what went wrong in a run. Apart from it, since neither is a fault: open, what a check that is done found still missing in the draft; skipped, why a step was left out (its reason stands in its output). hidden: how many steps went wrong whose words stay with a company */
export const faults = (steps) => { const of = (f, t = (s) => s.error) => steps.filter((s) => f(s) && t(s)).map((s) => say(t(s))); return { errors: of((s) => !['skipped', 'done'].includes(s.state)), open: of((s) => s.state === 'done'), skipped: of((s) => s.state === 'skipped', (s) => s.error ?? s.output), hidden: steps.filter((s) => s.hidden && ['failed', 'refused'].includes(s.state)).length }; };
/** the steps that did not simply go through, each state by its own word: "1 failed · 2 skipped" */
export const stepCounts = (steps, of = ['failed', 'refused', 'stopped', 'skipped']) => of.map((k) => [steps.filter((s) => s.state === k).length, k]).filter(([n]) => n).map(([n, k]) => `${n} ${w(`runs.res.${k}`).toLowerCase()}`).join(' · ');
/** what each step is called: an agent by name and version, an owner's own step by its name. Of a company's step the server sends the kind only, so it is the kind and its number of that kind; what a check looked at is not guessed */
export function stepLabels(steps) {
  const no = {}, tools = steps.filter((s) => s.hidden && s.kind === 'tool').length;
  return new Map(steps.map((s) => { const i = (k) => (no[k] = (no[k] ?? 0) + 1); return [s.seq, s.kind === 'agent' && s.agent ? `${runAgent(s)} v${s.version}` : !s.hidden ? nameEn(s.name) : s.kind === 'tool' ? w('runs.toolN', { i: i('tool'), n: tools }) : s.kind === 'decision' ? (s.name === 'decision' ? w('runs.ty.decision') : w('runs.decided', { what: s.name })) : s.name === 'refused' ? w('runs.refusedN') : w('runs.checkN', { i: i('check') })]; }));
}
/** steps beside each other that are the same to the reader, three or more, as one group; every other step stands alone */
export function foldSteps(kids, steps) {
  const key = (s) => (s.hidden && ['tool', 'check'].includes(s.kind) && s.name !== 'refused' && !steps.some((x) => x.parent === s.seq) ? `${s.kind} ${s.state}` : null), out = [];
  for (const s of kids) { const k = key(s), last = out.at(-1); if (k && last?.key === k) last.steps.push(s); else out.push({ key: k, steps: [s] }); }
  return out.flatMap((g) => (g.key && g.steps.length > 2 ? [g] : g.steps.map((s) => ({ key: null, steps: [s] }))));
}
/** the kept runs of one agent by who made them. The server hands out the newest 50 of 90 days; cut: there are more. canTry: the two agents of the tool workshop have no page to be tried on */
export const triesOf = (runs, r) => { const own = runs.runs.filter((x) => x.agent === r.agent), n = (where, all) => own.filter((x) => x.where === where && (all || x.version === r.version)).length; return { canTry: !['tool-builder', 'tool-evaluator'].includes(r.agent), mine: n('playground'), all: n('playground', true), company: n('studio'), companyAll: n('studio', true), total: own.length, cut: Boolean(runs.cut?.has(r.agent)) }; };
/** what ran here of one version, apart from what the Lab proved. null: not read yet. absent: it is only in the Lab. ran: a run or a call is on file. others: the kept runs of the other versions, each under its own number, in no count of this one */
export function ranHere(runs, r) {
  if (r.here === false) return { absent: true, ran: false, n: 0, others: [] };
  if (!runs) return null;
  const own = runs.runs.filter((x) => x.agent === r.agent), mine = own.filter((x) => x.version === r.version), last = usedAt(runs, r), others = new Map();
  for (const x of own) if (x.version !== r.version) { const o = others.get(x.version) ?? { version: x.version, n: 0, at: x.at }; o.n += 1; if (o.at < x.at) o.at = x.at; others.set(x.version, o); }
  return { ran: Boolean(mine.length || last.id || last.day || last.within), n: mine.length, real: mine.filter((x) => evidenceKind(x.evidence) === 'real').length, last, others: [...others.values()].sort((a, b) => b.version - a.version), cut: Boolean(runs.cut?.has(r.agent)) };
}
/** what the evidence still leaves open. The server judges the package by its own words, so a real result of the Lab for these very bytes answers two of its sentences: no real AI, and no model named */
export const leftOpen = (missing, e) => missing.filter((m) => !(e.kind === 'real' && m.startsWith('ไม่ได้สอบกับ AI จริง')) && !(e.model && m.startsWith('ไม่ได้บอกว่าสอบกับโมเดลไหน')));
/** the versions from a Lab that work now and have not run here: what the Lab proved of them is said, and no run of an earlier version is read as theirs */
export const notRunYet = (rows, runs, agent = '') => rows.filter((r) => r.state === 'inuse' && r.src === 'lab' && (!agent || r.agent === agent) && ranHere(runs, r)?.ran === false);
/** is the version of this run the one that works now */
export const worksNow = (rows, run) => rows.some((r) => r.here && r.state === 'inuse' && r.agent === run.agent && r.version === run.version);
/** the versions that have a signal, most urgent first */
export function signals(d) {
  const { rows, map } = d, stopped = new Set(nodesOf(map).filter((n) => n.agent && n.stopped).map((n) => `${n.agent}~${n.version}`)), ready = new Set(readyToUse(rows, d.unsure)), out = [];
  const why = (r) => (r.here && stopped.has(`${r.agent}~${r.version}`) ? [0, 'sStopped', 'bad'] : r.flags.includes('withdrawn') ? [1, 'sWithdrawn', 'bad'] : r.state === 'inuse' && rows.some((x) => x.role === r.role && x.agent === r.agent && x.state === 'available' && x.version > r.version) ? [2, 'sNew', 'wait'] : ready.has(r) ? [3, 'sUse', 'wait'] : r.state === 'inuse' && evKind(r) === 'none' ? [4, 'sNone', ''] : null);
  for (const r of rows) { const x = why(r); if (x) out.push({ r, rank: x[0], signal: x[1], tone: x[2] }); }
  return out.sort((a, b) => a.rank - b.rank);
}
/** what needs an administrator, each with its count and the place that shows exactly that */
export function priorities(d, now = Date.now()) {
  const { map, rows } = d, bad = problemsOf(map), stopped = nodesOf(map).filter((n) => n.stopped || n.who?.stopped), st = linkState(d.link.link, now), ready = readyToUse(rows, d.unsure);
  return [['pBlocked', bad.length, 'bad', url.map(bad[0]?.at)], ['pStopped', stopped.length, 'bad', url.map(stopped[0]?.agent ?? stopped[0]?.slot)], ['pSync', st === 'connected' ? 0 : 1, linkTone(st), '#/lab'], ['pRoute', map.team.unmeasured ? 1 : 0, 'wait', '#/map'], ['pNew', filterRows(rows, { state: 'available' }).length, 'wait', url.registry({ state: 'available' })], ['pUse', ready.length, 'wait', ready.length === 1 ? url.agent(ready[0], ready[0].version) : url.registry({ state: 'imported' })]];
}
/** the one thing to do next, and why */
export function nextAction(d, rows, fmt, now = Date.now()) {
  const { map, link } = d, set = map.set.version, problems = map.draft ? problemsOf(map) : [], st = linkState(link.link, now);
  if (map.draft?.old) return { title: w('ov.nOld'), why: w('ov.nOldWhy'), do: w('ov.nOldDo'), href: '#/map' };
  if (problems.length) return { title: w('ov.nProblem', { n: howMany(problems.length, 'thing') }), why: w('ov.nProblemWhy', { set, name: problems[0].name, why: problems[0].why }), do: w('ov.nProblemDo'), href: url.map(problems[0].at) };
  if (map.draft) return { title: w('ov.nDraft', { n: howMany(changesOf(map.draft.changes).length, 'change') }), why: w('ov.nDraftWhy', { at: fmt(map.draft.at) }), do: w('ov.nDraftDo'), href: '#/map?review=1' };
  if (st === 'not_connected') return { title: w('ov.nConnect'), why: w('ov.nConnectWhy'), do: w('ov.nConnectDo'), href: '#/lab' };
  if (!['connected', 'stale'].includes(st)) return { title: w('ov.nLink'), why: say(link.link.reason), do: w('ov.nLinkDo'), href: '#/lab' };
  if (st === 'stale') return { title: w('ov.nSync'), why: w('ov.nSyncWhy', { at: fmt(link.link.okAt) }), do: w('ov.nSyncDo'), href: '#/lab' };
  const news = rows.filter((r) => r.state === 'available')[0];
  if (news) { const now2 = rows.find((r) => r.role === news.role && r.state === 'inuse'); return { title: w('ov.nImport', { name: news.name, v: news.version }), why: w('ov.nImportWhy', { now: now2 ? w('ov.nImportNow', { v: now2.version }) : '' }), do: w('ov.nImportDo'), href: url.review('agent', news.agent, news.version, news.sha) }; }
  const ready = readyToUse(rows, d.unsure)[0];
  if (ready) return { title: w('ov.nUse', { name: ready.name, v: ready.version }), why: w('ov.nUseWhy'), do: w('ov.nUseDo', { name: ready.name }), href: url.agent(ready, ready.version) };
  return { title: w('ov.nNone'), why: w('ov.nNoneWhy', { set }), do: w('ov.nNoneDo'), href: '#/map', calm: true };
}

/** the roles a press moved, from the row of the server; a long row comes cut, and then the names in it are said and that there is more */
export function movedOf(text) {
  let all; try { all = JSON.parse(text); } catch { all = null; }
  if (!Array.isArray(all)) return { rows: [...String(text ?? '').matchAll(/"(?:agent|slot)":"([a-z0-9-]+)","was"/g)].map((m) => ({ what: roleName(ROLES[m[1]] ? m[1] : `slot:${m[1]}`), was: '', now: '' })), cut: true };
  const seat = (role, s) => (s === null || s === undefined ? w('map.self') : s.gone ? w('map.isGone') : `${s.agent && s.agent !== role ? `${nameEn(s.agent)} ` : ''}v${s.version}${s.off ? ', off' : ''}`);
  return { rows: all.map((m) => ('team' in m ? change(m.team) : 'slot' in m ? { what: roleName(`slot:${m.slot}`), was: seat(null, m.was), now: seat(null, m.now) } : { what: roleName(m.agent), was: seat(m.agent, m.was), now: seat(m.agent, m.now) })), cut: false };
}
/** a refusal with the version it is about, named once */
export const refusal = (r) => { const t = say(r.why); return !r.agent || t.includes(`v${r.version}`) ? t : `${ROLES[r.agent] ? roleName(r.agent) : r.agent} v${r.version}: ${t}`; };
const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) < 5000, agentV = (id, v) => `${ROLES[id] ? roleName(id) : nameEn(id)} v${v}`;
/** who changed what, newest first. The server writes every event since migration 083; what is older, or tells more (the roles a set moved), comes from its other rows, and nothing is told twice */
export function auditRows({ uses, versions, subs, stops, link, people }) {
  const who = (id) => people.get(id) ?? null, out = [], u = [...uses].sort((a, b) => b.id - a.id), events = link.link.events ?? [], labAt = (e) => (e.base ? w('audit.at', { lab: labName(e.lab ? { name: e.lab } : null), base: e.base }) : null);
  const pressed = (x) => events.find((e) => e.ok && ['activate', 'back'].includes(e.what) && e.set === x.version && near(e.at, x.at)), shown = new Set();
  u.forEach((x, i) => { const e = pressed(x); if (e) shown.add(e.id); out.push({ at: x.at, who: e?.by ?? who(x.by_user), kind: x.back ? 'back' : 'activated', from: u[i + 1]?.version ?? (x.id === 1 ? 1 : null), to: x.version, moved: movedOf(x.moved), check: 'ok' }); });
  for (const e of events) {
    if (shown.has(e.id)) continue;
    const row = { at: e.at, who: e.by, sha: e.sha256, lab: labAt(e) };
    if (!e.ok) out.push({ ...row, kind: 'refused', what: '', check: null, why: `${w(`audit.tried.${e.what}`, { n: e.set, base: e.base })}: ${refusal(e)}` });
    else if (e.what === 'import') out.push({ ...row, kind: 'imported', what: agentV(e.agent, e.version), check: 'okImport', more: e.why ? say(e.why) : null });
    else if (e.what === 'team') out.push({ ...row, kind: 'imported', what: w('audit.teamIn', { id: e.agent, v: e.version }), check: 'okImport' });
    else if (['activate', 'back'].includes(e.what)) out.push({ ...row, lab: null, kind: e.what === 'back' ? 'back' : 'activated', from: null, to: e.set, moved: { rows: [], cut: false }, check: 'ok' });
    else out.push({ ...row, lab: null, kind: e.what, what: labAt(e) ?? '', check: e.what === 'forget' ? null : 'okConn' });
  }
  for (const v of [...versions, ...subs]) if (v.made === 'lab' && !events.some((e) => e.ok && e.what === 'import' && e.agent === v.agent && e.version === v.version)) out.push({ at: v.taken_at, who: who(v.taken_by), kind: 'imported', what: agentV(v.agent, v.version), check: 'okImport' });
  for (const s of stops) out.push({ at: s.at, who: who(s.by_user), kind: s.stopped ? 'stopped' : 'resumed', what: agentV(s.agent, s.version), check: null });
  for (const r of link.link.refusals) if (!events.some((e) => !e.ok && e.why === r.why && near(e.at, r.at))) out.push({ at: r.at, who: null, kind: 'refused', what: '', check: null, why: refusal(r) });
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
/** the names of people the answers give, by their number */
export function peopleOf(uses, map, me) { const m = new Map(me ? [[me.id, me.displayName]] : []); const named = [map.set, ...map.sets]; for (const u of uses) { const s = named.find((x) => x.at === u.at && x.by); if (s) m.set(u.by_user, s.by); } return m; }

/** two texts line by line: ' ' the same, '-' only in the first, '+' only in the second */
export function diffLines(a, b) {
  const x = String(a ?? '').split('\n'), y = String(b ?? '').split('\n'), n = x.length, m = y.length;
  if (n * m > 4_000_000) return [...x.map((t) => ['-', t]), ...y.map((t) => ['+', t])];
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n || j < m) if (i < n && j < m && x[i] === y[j]) { out.push([' ', x[i++]]); j++; } else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) out.push(['-', x[i++]]); else out.push(['+', y[j++]]);
  return out;
}
export const evidenceKind = (e) => ({ live: 'real', recorded: 'recorded', simulated: 'simulated', code: 'code' })[e] ?? 'unknown';
export const runAgent = (r) => (ROLES[r.agent] ? roleName(r.agent) : nameEn(r.agent));
/** which check of an import a refusal is about, by what the server said; the ones before it had passed */
export function failedCheck(th) { const t = String(th); return /ยังไม่ได้รับอนุมัติ|^Lab ถอน|ไม่ได้บอกว่าใครอนุมัติ/.test(t) ? 'approved' : /ข้อตกลงรุ่น/.test(t) ? 'contract' : /(?:บอกว่าทำ|ทีมมี|แอปนี้ไม่มี)บทบาท "|ไฟล์นี้ไม่ใช่ agent/.test(t) ? 'role' : /ที่ได้มาไม่ตรงกับที่|แต่เนื้อไม่ตรงกัน/.test(t) ? 'hash' : /ขอใช้|ขออ่าน|ขอสิทธิ์|ขอส่ง/.test(t) ? 'perm' : null; }
/** what a card of AI Connection offers in each state. A sign-in that could not be read always has a way to sign in again */
export const waysOn = (state, bound) => ({ connected: ['test', 'reconnect', 'disconnect'], by_hand: ['test'], signed_out: ['connect'], disconnected: ['connect'], ended: ['reconnect', 'disconnect'], other_method: bound ? ['reconnect', 'disconnect'] : ['reconnect'], check_failed: bound ? ['reconnect', 'disconnect'] : ['connect'], signing_in: ['cancel'] })[state] ?? [];
