// Test data for comparing the live Engineering pages with the preview: node tests/frame/data.mjs <base address> <login file> [the local folder of that install, for a pretend sign-in]
// It writes the content of the preview's own sample projects into an install made for this, only through the server's addresses. It is no part of the app: nothing in server/ or studio/ reads it.
// The login file has two lines, "Name: …" and "Password: …"; nothing of it is printed.
import fs from 'node:fs';
import { seed } from '../../studio/fixtures/index.js';
import { seedBrain, seedSkills } from '../../studio/fixtures/resources.js';
import { addNode, makeNode } from '../../studio/workflow/graph.js';

const [base, login, local] = process.argv.slice(2), file = fs.readFileSync(login, 'utf8'), of = (k) => new RegExp(`^${k}: *(.+)$`, 'mi').exec(file)[1].trim();
let cookie = '', person = null;
async function call(method, path, body, project) {
  const res = await fetch(base + path, { method, headers: { origin: base, 'content-type': 'application/json', cookie, ...(person ? { 'x-touchstone-user': String(person) } : {}), ...(project ? { 'x-touchstone-project': project } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.getSetCookie(); if (set.length) cookie = set.map((x) => x.split(';')[0]).join('; ');
  const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.error ?? ''}`); return data;
}
await call('POST', '/api/login', { username: of('Name'), password: of('Password') });
if ((await call('GET', '/api/me')).role !== 'builder') await call('POST', '/api/session/role', { role: 'engineer' });
person = (await call('GET', '/api/studio/world')).me.id;

const plain = { agent: null, skills: [], tools: [], notes: [], onFail: { do: 'stop' } }, OWES = ['in', 'out', 'capability', 'evidence', 'approvalFor', 'onMissing', 'onFail', 'retries', 'reads'];
/** a drawn graph → what the server keeps: the draft (fields, steps in their order, outputs), and beside it the canvas (Conditions, For each, phases, lines that are not the order, what a step owes) */
function draftOf(g, app) {
  const fields = [], steps = [], outputs = [], canvas = { branches: [], groups: [], lines: [], loose: [], steps: {} }, typeOf = new Map(g.nodes.map((n) => [n.id, n.type])), main = g.edges.filter((e) => e.kind !== 'data'), given = (n) => ['input', 'file'].includes(typeOf.get(n)), joined = (id) => main.some((e) => e.to === id && !given(e.from));
  for (const n of g.nodes) {
    const s = { ...plain, id: n.id, name: n.name, does: n.purpose ?? '' }, source = g.edges.find((e) => e.to === n.id && given(e.from)), from = source ? `field:${source.from}` : g.edges.some((e) => e.to === n.id) ? 'answer' : '';
    if (n.type === 'input' || n.type === 'file') fields.push({ id: n.id, name: n.name, help: n.purpose ?? '', kind: n.type === 'file' ? 'file' : 'long', must: true });
    else if (n.type === 'output') outputs.push({ id: n.id, name: n.name, from });
    else if (n.type === 'agent') steps.push({ ...s, who: 'ai', kind: 'ai', ...(app ? {} : { where: 'client' }), ...(source ? { with: { file: from } } : {}) });
    else if (n.type === 'human') steps.push({ ...s, who: 'person', kind: 'gate' });
    else if (n.type === 'check') steps.push({ ...s, who: 'code', kind: 'check', check: n.checks?.length ? [{ rule: 'length', max: 2000 }] : [], ...(from.startsWith('field:') ? { from } : {}) });
    else if (n.type === 'tool' || n.type === 'code') steps.push({ ...s, who: 'code', kind: 'tool', tool: 'text-rule', with: { text: from }, set: { trim: true, most: 2000 }, put: 'answer' });
    else if (n.type === 'capability') steps.push({ ...s, who: 'code', kind: 'tool', tool: `wanted:${n.id}`, with: { plan: joined(n.id) ? 'answer' : from, ...(source && joined(n.id) ? { file: from } : {}) }, put: 'answer', wanted: { id: n.id, name: n.name, purpose: n.purpose || n.name, inputs: [{ id: 'plan', name: 'Input', about: '', kind: 'text', must: true }, ...(source && joined(n.id) ? [{ id: 'file', name: 'File', about: '', kind: 'file', must: true }] : [])], outputs: [{ id: 'result', name: 'Result', about: '', kind: 'text' }] } });
    else if (n.type === 'branch') canvas.branches.push({ id: n.id, name: n.name, does: n.purpose ?? '', after: main.find((e) => e.to === n.id)?.from ?? null, paths: (n.conditions ?? []).map((c) => ({ label: c.label, when: c.when, to: g.edges.find((e) => e.from === n.id && e.label === c.label)?.to })), in: n.in, out: n.out ?? undefined });
    const owes = Object.fromEntries(OWES.filter((k) => n[k] !== undefined && n[k] !== null).map((k) => [k, n[k]])); if (n.type === 'code' && app) owes.type = 'code'; if (n.who) owes.who = person; if (n.type === 'output' && n.purpose) owes.purpose = n.purpose;
    if (n.type !== 'branch' && Object.keys(owes).length) canvas.steps[n.id] = owes;
  }
  canvas.groups = g.groups.map(({ id, kind, label, nodes, over, limit, exit, onFail, stop, collect }) => ({ id, kind, label, nodes, ...(kind === 'loop' ? { over, limit, exit, onFail, stop, collect } : {}) }));
  // the order of the steps draws the line from each to the next; where the graph has none there, the step stands alone and its lines are drawn by hand
  const order = [...steps.map((s) => s.id)], drawn = new Set(); order.forEach((id, i) => { const from = main.filter((e) => e.to === id && typeOf.get(e.from) !== 'branch' && !(i === 0 && given(e.from))).map((e) => e.from); if (i > 0 && from.includes(order[i - 1])) drawn.add(`${order[i - 1]}>${id}`); else if (i > 0 || !main.some((e) => e.to === id)) canvas.loose.push(id); });
  for (const o of outputs) if (main.some((e) => e.to === o.id && e.from === order.at(-1))) drawn.add(`${order.at(-1)}>${o.id}`); else canvas.loose.push(o.id);
  for (const e of main) if (typeOf.get(e.from) !== 'branch' && typeOf.get(e.to) !== 'branch' && !drawn.has(`${e.from}>${e.to}`)) canvas.lines.push({ from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}) });
  return { fields, steps, outputs, canvas };
}
const made = {};
async function lay(key, p, g, cases = []) {
  const id = made[key] = (await call('POST', '/api/projects', { name: p.name, about: p.description ?? '', goal: p.goal ?? '', kind: p.mode === 'app' ? 'app' : 'workflow', from: 'draft' })).id; if (!g?.nodes.length) return id;
  const d = draftOf(g, p.mode === 'app'), now = new Date().toISOString(), there = (await call('GET', `/api/project-files/${id}`, undefined, id)).files;
  for (const [path, value] of [['draft/flow.json', { formatVersion: 1, steps: d.steps, outputs: d.outputs }], ['draft/form.json', { formatVersion: 1, fields: d.fields }], ['draft/cases.json', { formatVersion: 1, cases: cases.map((c) => ({ at: now, id: c.id, name: c.name, given: String(c.input ?? c.name), input: {}, expect: String(c.expected ?? 'as described') })) }]]) await call('PUT', `/api/project-files/${id}`, { path, base: there[path]?.rev ?? null, value }, id);
  const print = (await call('GET', '/api/studio/world')).projects.find((x) => x.id === id).print; await call('POST', '/api/studio/canvas', { base: print, canvas: d.canvas }, id);
  return id;
}
const from = seed(), sets = Object.fromEntries(Object.values(from.tests).map((t) => [t.project, t.versions?.at(-1)?.cases ?? []])), first = Object.values(from.projects)[0].company;
for (const p of Object.values(from.projects).filter((x) => !x.archived && x.company === first)) await lay(p.id, p, from.graphs[p.graph], sets[p.id] ?? []);

// one step of every kind, as it stands when it was just placed: nothing in it, and no line to it
const made0 = { nodes: [], edges: [], groups: [] }, placed = ['input', 'file', 'agent', 'capability', 'check', 'branch', 'human', 'output'].map((t) => ({ ...makeNode(made0, { type: t }), id: t }));
placed.find((n) => n.type === 'branch').conditions = [{ label: 'yes' }, { label: 'otherwise', when: 'default' }];
addNode(made0, { type: 'loop' }); made.types = await lay('types', { name: 'Untitled workflow' }, { nodes: placed, edges: [], groups: [{ ...made0.groups[0], id: 'loop', limit: {}, over: undefined, stop: undefined, collect: undefined, pos: undefined }] });

// the project notes and Skills of the samples, and one question in each of the two threads that the samples have
const d = { brain: {}, skills: {} }, when = () => new Date().toISOString(); seedSkills(d, when); seedBrain(d, when);
for (const n of [...Object.values(d.brain)].filter((x) => x.scope.level === 'project' && made[x.scope.id])) await call('POST', '/api/notes', { name: n.name, text: n.versions.at(-1).content }, made[n.scope.id]);
for (const s of [...Object.values(d.skills)].filter((x) => x.scope.level === 'project' && made[x.scope.id])) await call('POST', '/api/project-skills', { name: s.name, text: s.versions.at(-1).content }, made[s.scope.id]);
// the threads need an AI: only the pretend program of tests/fakes, and only where the server itself says that it is one. Its sign-in ends when the file "finish" is there
const world = await call('GET', '/api/studio/world');
if (local && world.pretend === true) {
  const at = '/api/owner/ai-connection'; await call('POST', '/api/session/role', { role: 'owner' }); person = (await call('GET', '/api/me')).id;
  const joined = async () => (await call('GET', at)).providers.find((p) => p.id === 'claude').state === 'connected';
  if (!(await joined())) { // a connection that is there is left as it is
    await call('POST', `${at}/connect`, { provider: 'claude' }); fs.writeFileSync(`${local}/ai/claude/config/finish`, 'ok');
    for (let i = 0; i < 100 && !(await joined()); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  }
  await call('POST', '/api/session/role', { role: 'engineer' }); person = world.me.id;
  fs.writeFileSync(`${local}/ai/claude/home/answer-ask.json`, JSON.stringify({ answer: 'This is the answer of a pretend AI, for the comparison only.', steps: [] }));
  for (const [key, words] of [['course', 'Title rules'], ['video', 'Protected terms for episode 12']]) await call('POST', '/api/architect/ask', { words }, made[key]);
}
console.log(JSON.stringify(made));
