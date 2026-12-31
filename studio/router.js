// Every page and every panel has its own address, so Back and a reload land where you were.
//   #/c/<company>/projects
//   #/c/<company>/new[/<workflow|app>[/skill]]   what to build, then the page that makes it; the old new/skill and new/blank go to Build Workflow
//   #/c/<company>/p/<project>/<page>[/<sub>][/panel/<kind>[/<id>]]   page: overview · start · settings · soon
//   #/c/<company>/p/<project>/testing[/run/<run>[/step/<id>]|/new[/<case>[/<run it repeats>]]|/external/<new|run>]   runs, Run test, a manual MCP test
//   …/brain[/note/<id>[/v/<version>][/l/<line>][/edit][/from/<step>|/of/<run>]|/graph[/<node>[/around]]|/ask[/<ASK id>]|/questions]
//   …/skills[/skill/<id>…|/files|/file/<id>…]   the same tail as a note · …/runs · …/app   the landing of Build App
//   …/testing/cases[/<id>[/edit]|/new[/<run or proposal>]] · compare[/<a>/<b>[/<case>]] · evaluators[/<id>[/edit]]
//   …/testing/knowledge[/<question>]   the knowledge tests (brain/questions leads here) · …/runs/<ASK id>   one asked question with its trace (brain/ask/<id> leads here)
//   #/c/<company>/p/<project>/playground[/<thread>[/<tab>[/<id>]]]   tab: setup · activity · run · compare · msg (a message in view)
//   #/c/<company>/p/<project>/workflow[/fold/<ids>][/step/<id>[/edit]|/frame/<id>[/edit]|/edge/<id>][/panel/<kind>[/<id>]]
//        fold: the frames folded (ids joined by ~) · step: the step in the inspector · panel: problems · changes · run · agent · …
export function parse(hash = location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (!parts.length) return { page: 'home' };
  if (parts[0] !== 'c' || !parts[1]) return { page: 'missing' };
  const company = parts[1];
  const rest = parts.slice(2);
  const panelAt = rest.indexOf('panel');
  const panel = panelAt >= 0 ? { kind: rest[panelAt + 1], id: rest.slice(panelAt + 2).join('/') || undefined } : null;
  const main = panelAt >= 0 ? rest.slice(0, panelAt) : rest;
  if (main[0] === 'projects' && main.length === 1) return { page: 'projects', company, panel };
  if (main[0] === 'connect' && (main.length === 1 || (main[1] === 'from' && main.length === 3))) return { page: 'connect', company, ...(main[2]?.startsWith('#/c/') ? { from: main[2] } : {}), panel };
  if (main[0] === 'new') {
    const old = ['skill', 'blank'].includes(main[1]);
    const mode = old ? 'workflow' : ['workflow', 'app'].includes(main[1]) ? main[1] : null;
    return { page: 'new', company, mode, sub: mode && (old ? main[1] : main[2]) === 'skill' ? 'skill' : undefined };
  }
  if (main[0] === 'p' && main[1]) {
    const page = main[2] ?? 'overview';
    if (!['overview', 'start', 'settings', 'soon', 'playground', 'workflow', 'testing', 'brain', 'skills', 'runs', 'app'].includes(page)) return { page: 'missing', company };
    if (page === 'playground') return { page, company, project: main[1], sub: main[3], tab: main[4], tabId: main.slice(5).join('/') || undefined, panel };
    if (page === 'workflow') return { page, company, project: main[1], wf: parseWf(main.slice(3)), panel };
    if (page === 'testing') return { page, company, project: main[1], sub: main.slice(3).join('/') || undefined, ...verIn(main[3]), panel };
    if (['brain', 'skills', 'runs'].includes(page)) return { page, company, project: main[1], sub: main.slice(3).join('/') || undefined, panel };
    return { page, company, project: main[1], sub: main[3], panel };
  }
  return { page: 'missing', company };
}

// the saved version that is tested, by its number and the beginning of its exact revision: testing/v<n>~<revision>/<the rest>. None: the draft. It stays in route.sub, so Back, a reload and a panel keep it
const verIn = (seg) => { const m = /^v(\d+)~([\w-]+)$/.exec(seg ?? ''); return m ? { ver: { n: Number(m[1]), rev: m[2] } } : {}; };
/** the rest of an address of Testing, without the version */
export const restOf = (route) => (route.ver ? (route.sub ?? '').split('/').slice(1).join('/') : route.sub ?? '');
/** an address of Testing. ver: { n, rev } or a saved version { n, revision }; null: the draft */
export const testAt = (co, id, ver, path = '') => url.page(co, id, 'testing', [ver ? `v${ver.n}~${String(ver.rev ?? ver.revision).slice(0, 8)}` : '', path].filter(Boolean).join('/') || undefined);

// the tail of an item's address: what comes after note/, skill/ or file/
export function parseItem(segs) {
  const x = { id: segs[0] ?? null, version: null, line: null, edit: false, from: null, run: null };
  for (let i = 1; i < segs.length; i++) {
    if (segs[i] === 'v') x.version = segs[++i] ?? null;
    else if (segs[i] === 'l') x.line = Number(segs[++i]) || null;
    else if (segs[i] === 'edit') x.edit = true;
    else if (segs[i] === 'from') x.from = segs[++i] ?? null;
    else if (segs[i] === 'of') x.run = segs[++i] ?? null;
  }
  return x;
}

function parseWf(segs) {
  const wf = { fold: [], step: null, frame: null, edge: null, edit: false, res: null, from: null, version: null, vs: null };
  for (let i = 0; i < segs.length; i++) {
    const k = segs[i];
    if (k === 'fold') wf.fold = (segs[++i] ?? '').split('~').filter(Boolean);
    else if (k === 'step') wf.step = segs[++i] ?? null;
    else if (k === 'frame') wf.frame = segs[++i] ?? null;
    else if (k === 'edge') wf.edge = segs[++i] ?? null;
    else if (k === 'version') wf.version = segs[++i] ?? null; // a saved version, read only
    else if (k === 'vs') wf.vs = segs[++i] ?? null;
    else if (k === 'edit') wf.edit = true;
    else if (k === 'from') wf.from = segs[++i] ?? null; // the test run that led here
    else if (k === 'res') { const kind = segs[++i]; const [id, version] = (segs[++i] ?? '').split('@'); wf.res = { kind, id, version: version || null }; }
    else if (k === 'of' && wf.res) wf.res.run = segs[++i] ?? null; // the item as that test run used it
  }
  return wf;
}

const enc = encodeURIComponent;
export const url = {
  projects: (co) => `#/c/${enc(co)}/projects`,
  // from: the page a person came from, for the way back
  connect: (co, from) => `#/c/${enc(co)}/connect${from ? `/from/${enc(from)}` : ''}`,
  new: (co, mode, way) => `#/c/${enc(co)}/new${mode ? `/${mode}` : ''}${mode && way ? `/${way}` : ''}`,
  page: (co, id, page = 'overview', sub) => `#/c/${enc(co)}/p/${enc(id)}/${page}${sub ? `/${sub.split('/').map(enc).join('/')}` : ''}`,
  // a manual MCP test of a draft: 'new' or a Run ID
  xt: (co, id, run = 'new') => `#/c/${enc(co)}/p/${enc(id)}/testing/external/${enc(run)}`,
  // a note, a Skill or a file at a version: with the step or the run it was opened from, and the line a search led to
  item: (co, id, r, { line, edit, from, run } = {}) => url.page(co, id, r.kind === 'brain' ? 'brain' : 'skills', [r.kind === 'brain' ? 'note' : r.kind, r.id, ...(r.version != null ? ['v', String(r.version)] : []), ...(line ? ['l', String(line)] : []), ...(edit ? ['edit'] : []), ...(from ? ['from', from] : []), ...(run ? ['of', run] : [])].join('/')),
  // the canvas: what is folded, what is chosen, which panel is open
  wf: (co, id, { fold = [], step, frame, edge, edit, res, from, panel, version, vs } = {}) => `#/c/${enc(co)}/p/${enc(id)}/workflow${version ? `/version/${enc(version)}` : ''}${version && vs ? `/vs/${enc(vs)}` : ''}${fold.length ? `/fold/${fold.map(enc).join('~')}` : ''}${step ? `/step/${enc(step)}` : frame ? `/frame/${enc(frame)}` : edge ? `/edge/${enc(edge)}` : ''}${from && step ? `/from/${enc(from)}` : ''}${edit && (step || frame) ? '/edit' : ''}${res && step ? `/res/${res.kind}/${enc(res.id)}${res.version != null ? `@${enc(res.version)}` : ''}${res.run ? `/of/${enc(res.run)}` : ''}` : ''}${panel ? panelPath(panel) : ''}`,
  pg: (co, id, thread, tab, tabId) => `#/c/${enc(co)}/p/${enc(id)}/playground${thread ? `/${enc(thread)}` : ''}${thread && tab ? `/${tab}` : ''}${thread && tab && tabId ? `/${enc(tabId)}` : ''}`,
};

// a reference to evidence ({ kind, id }) as the tail of an address, and back
export function panelPath(ref) {
  if (!ref) return '';
  if (ref.kind === 'runs') {
    const id = ref.id ?? (ref.date ? `day-${ref.date}` : `${ref.filter ?? 'all'}-${ref.days ?? 30}`);
    return `/panel/runs/${id}`;
  }
  return `/panel/${enc(ref.kind)}${ref.id ? `/${enc(ref.id)}` : ''}`;
}

export function withPanel(route, ref) {
  if (route.page === 'workflow') return url.wf(route.company, route.project, { ...route.wf, panel: ref });
  return `${url.page(route.company, route.project, route.page, route.sub)}${panelPath(ref)}`;
}
export const withoutPanel = (route) => (route.page === 'workflow' ? url.wf(route.company, route.project, route.wf) : url.page(route.company, route.project, route.page, route.sub));

// where a next action is done: the exact thing, or the page whose button does it; null when nothing is left to do here
const EDITED = ['purpose', 'capability', 'who', 'executor', 'tool', 'evidence', 'checks', 'paths', 'over', 'limit']; // what is filled in the form of a step or a loop; the rest stands beside its lines
export function nextUrl(co, p, act, home) {
  if (!act || act.kind === 'none') return null;
  if (act.kind === 'fill') { const { page, step, frame, field, note } = act.row.open; return page === 'brain' ? url.page(co, p.id, 'brain', `new/${note}`) : page === 'overview' ? url.page(co, p.id) : page === 'cases' ? url.page(co, p.id, 'testing', 'cases/new') : url.wf(co, p.id, { step, frame, edit: EDITED.includes(field) }); }
  if (act.kind === 'talk' || act.kind === 'begin') return url.page(co, p.id, 'playground');
  if (act.kind === 'thread') return url.page(co, p.id, 'start');
  if (act.kind === 'item') return url.item(co, p.id, act.ref, { from: act.step });
  if (act.kind === 'canvas') return url.wf(co, p.id, act.step ? { step: act.step, from: act.from } : {});
  if (act.kind === 'xt') return url.xt(co, p.id);
  if (act.kind === 'run') return url.page(co, p.id, 'testing', `run/${act.id}`);
  if (act.kind === 'cases') return url.page(co, p.id, 'testing', 'cases');
  if (act.kind === 'evidence') return withPanel({ company: co, project: p.id, page: 'overview' }, act.ref);
  if (act.kind === 'attach') return withPanel({ company: co, project: p.id, page: 'overview' }, { kind: 'file', id: act.slot });
  return url.page(co, p.id, home);
}

export function go(hash, { replace = false } = {}) {
  if (location.hash === hash) return;
  if (replace) location.replace(hash);
  else location.hash = hash;
}
