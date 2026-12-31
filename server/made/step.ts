// A step that uses a made tool: kind 'tool', tool 'made:<id>@<version>'. The version is pinned and stays until a person moves it; no latest.
//   sources as every tool's (steps/tool.ts), and 'file:<step id>.<output id>' for a file an earlier step made; 'field:<id>' may be a file field
//   text, number and json outputs become facts (by the output's id) or the answer; files stay with the job (outputs.ts) and show in it
//   where: 'app' (default) runs it in the box here · 'client' only the person's own AI over MCP does it, and code checks its typed answer like a tool's
// Registered tools run in a draft's test too, with the same box. Every run is a row (store.ts keepRun).
import fs from 'node:fs';
import path from 'node:path';
import { companyOf } from '../access.ts';
import type { AppContext } from '../context.ts';
import { freeName, keepFile, outputPath } from '../outputs.ts';
import type { Project } from '../project.ts';
import { uploadPath, uploadsOf } from '../uploads.ts';
import { newId } from '../util.ts';
import type { At, RoundState, Stop } from '../steps/kinds.ts';
import type { MadeStep } from '../steps/made.ts';
// steps/made.ts is not imported here: it reads the kinds, which read this file. tool.ts hands its fails() in
type Fails = (at: At, step: MadeStep, state: RoundState, why: string, seen: { input: string; output: string }, how?: { broke?: boolean; kind?: string }) => Stop;
let fails: Fails = () => { throw new Error('made/step.ts: fails() not handed in'); };
import { flowOf } from '../project.ts';
import { getVersion } from '../versions.ts';
import { lastProbe, whyOff } from './probe.ts';
import { dropWork, runTool, type Value } from './run.ts';
import { isFileKind, refOf, REFUSE, refText, type Kind, type MadeRef, type ToolSpec } from './spec.ts';
import { keepRun, toolOf, versionOf, type VersionRow } from './store.ts';

export type Where = 'app' | 'client';
export type MadeToolStep = MadeStep & { tool: string; with?: Record<string, string>; put?: 'answer' | 'facts'; where?: Where };
/** a file a step made, kept in the state of the round: by step and output; path: where the app keeps it (the job's outputs, or a try's own folder) */
export type MadeFile = { step: string; output: string; name: string; path: string; kind: Kind };

/** the registered version a step names, or why it may not be used */
export function usable(db: AppContext['db'], company: string, ref: MadeRef): { v: VersionRow; spec: ToolSpec } | { why: string } {
  const tool = toolOf(db, company, ref.id), v = tool ? versionOf(db, company, ref.id, ref.version) : null, said = refText(ref);
  if (!tool || !v) return { why: REFUSE.notRegistered(said) };
  if (tool.offAt || v.state === 'off') return { why: REFUSE.switchedOff(said) };
  if (!v.registeredAt || v.state !== 'registered') return { why: REFUSE.notRegistered(said) };
  return { v, spec: { ...(v.spec as ToolSpec), tests: v.tests } };
}

// ---------- for the draft (publish.ts) and the Architect: what a made step reads, and what stands in its way ----------

/** the inputs of a made tool by id and name (for sources), or why the step cannot use it */
export function madeInputs(context: Pick<AppContext, 'db'> & { project: Pick<Project, 'id'> }, tool: string): { inputs: { id: string; name: string; kind: Kind; must: boolean }[]; outputs: { id: string; name: string; kind: Kind }[]; name: string; print: string } | { why: string } {
  const ref = refOf(tool), company = companyOf(context.db, context.project.id);
  if (!ref || !company) return { why: tool.startsWith('made:') ? `"${tool.slice(0, 60)}" ต้องเป็น made:<รหัส>@<รุ่น> รุ่นเดียวที่ลงทะเบียนแล้ว` : REFUSE.unknown };
  const u = usable(context.db, company, ref);
  if ('why' in u) return u;
  return { inputs: u.spec.inputs.map((i) => ({ id: i.id, name: i.name, kind: i.kind, must: i.must })), outputs: u.spec.outputs.map((o) => ({ id: o.id, name: o.name, kind: o.kind })), name: u.spec.name, print: u.v.print };
}
/** what is wrong with where a step runs, or null. A step the person's own AI does gives words, numbers and json only: a file cannot come back that way */
export function wrongWhere(where: unknown, outputs: { kind: Kind }[]): string | null {
  if (where === undefined || where === 'app') return null;
  if (where !== 'client') return 'ที่ทำของขั้น (where) ต้องเป็น app หรือ client';
  return outputs.some((o) => isFileKind(o.kind)) ? 'ขั้นที่ AI ของผู้ใช้ทำเอง ส่งกลับได้เฉพาะข้อความ ตัวเลข และ json ไม่ใช่ไฟล์' : null;
}

/** may a job of this version begin here, now, at this door? Said before the job is taken (local/ready.ts notReady), so that nobody waits for work that cannot begin */
export function madeNotReady(context: Pick<AppContext, 'db' | 'config'> & { door?: 'mcp' }, project: Project, versionId: string): string | null {
  let steps: MadeToolStep[] = [];
  try { steps = flowOf(project, getVersion(project.workflowDir, versionId)).steps as MadeToolStep[]; } catch { return null; }
  if (steps.some((s) => s.where === 'client') && context.door !== 'mcp') return REFUSE.client;
  const made = steps.filter((s) => s.kind === 'tool' && s.tool?.startsWith('made:') && s.where !== 'client');
  if (!made.length) return null;
  const company = companyOf(context.db, project.id);
  if (!company) return REFUSE.unknown;
  for (const s of made) { const ref = refOf(s.tool), u = ref ? usable(context.db, company, ref) : { why: REFUSE.notRegistered(s.tool) }; if ('why' in u) return u.why; }
  const probe = lastProbe();
  return probe && !probe.closed ? probe.why : null;
}

// ---------- the step itself ----------

const shown = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));
const words = (outputs: Record<string, Value>, files: MadeFile[], spec: ToolSpec): string => [...spec.outputs.filter((o) => !isFileKind(o.kind)).map((o) => `${o.id}: ${shown(outputs[o.id])}`), ...files.map((f) => `${f.output}: ${f.name}`)].join('\n');
export const triesDir = (config: Pick<AppContext['config'], 'dataDir'>, round: string): string => path.join(config.dataDir, 'made', 'tries', round);

/** a try's files go away after a day; a job's stay with the job */
function cleanTries(config: AppContext['config']): void {
  const dir = path.join(config.dataDir, 'made', 'tries');
  for (const d of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { const at = path.join(dir, d); try { if (Date.now() - fs.statSync(at).mtimeMs > 86_400_000) fs.rmSync(at, { recursive: true, force: true }); } catch { /* gone */ } }
}

/** the value of a source for one input of the tool: words (valueOf) or a file of the app */
function fileFor(at: At, state: RoundState, source: string | undefined, kind: Kind): string | { why: string } | null {
  const f = (source ?? '').trim();
  if (f.startsWith('file:')) {
    const [step, output] = f.slice(5).split('.'), made = (state.files ?? []).findLast((x) => x.step === step && x.output === output);
    if (!made) return at.job ? { why: `ยังไม่มีไฟล์ "${output}" จากขั้น ${step}` } : null; // a try: that step did not run either
    if (made.kind !== kind) return { why: `ไฟล์ "${output}" จากขั้น ${step} ไม่ใช่ชนิดที่เครื่องมือรับ` };
    return fs.existsSync(made.path) ? made.path : { why: `ไฟล์ "${made.name}" ไม่อยู่แล้ว` };
  }
  if (f.startsWith('field:')) {
    if (!at.job) return at.files?.[f.slice(6)] ?? null; // a try or a test: the file given with it (a try's upload, a case's file), or none, and then only its name is there
    const field = f.slice(6), up = uploadsOf(at.context.db, at.job).findLast((u) => u.field === field);
    return up ? uploadPath(at.context.config, up.id) : null;
  }
  return null;
}

export async function madeTool(at: At, step: MadeToolStep, state: RoundState, valueOf: (source: string | undefined) => string, failing: Fails): Promise<Stop> {
  fails = failing;
  const { db, config } = at.context, ref = refOf(step.tool), company = companyOf(db, at.context.project.id) ?? '';
  const u = ref ? usable(db, company, ref) : { why: REFUSE.notRegistered(step.tool) };
  if ('why' in u) return fails(at, step, state, u.why, { input: '', output: u.why }, { kind: 'tool made' });
  const { v, spec } = u, inputs: Record<string, Value> = {}, files: Record<string, string> = {}, seen: string[] = [];
  for (const i of spec.inputs) {
    const source = step.with?.[i.id];
    if (isFileKind(i.kind)) {
      const file = fileFor(at, state, source, i.kind);
      if (file && typeof file === 'object') return fails(at, step, state, file.why, { input: seen.join('\n'), output: file.why }, { kind: 'tool made' });
      if (file) { files[i.id] = file; seen.push(`${i.id}: (ไฟล์) ${path.basename(file)}`); }
      continue;
    }
    const raw = valueOf(source);
    inputs[i.id] = i.kind === 'number' && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : i.kind === 'json' ? (() => { try { return JSON.parse(raw); } catch { return raw; } })() : raw;
    seen.push(`${i.id}: ${raw}`);
  }
  const input = seen.join('\n');
  // a try or a draft's test sends no file: a tool that needs one is not run there, and the words say what a real job would do, as for a script of this machine (local/try.ts)
  const lacking = !at.job ? spec.inputs.filter((i) => i.must && isFileKind(i.kind) && !files[i.id]) : [];
  if (lacking.length) {
    const said = `งานจริงจะรัน "${spec.name}" (${refText({ id: v.tool, version: v.version })}) กับไฟล์ ${lacking.map((i) => i.name).join(', ')}`;
    if (step.put === 'answer') state.draft = [state.draft, said].filter(Boolean).join('\n');
    at.done(null, 'ในการลองไม่มีไฟล์ จึงยังไม่ได้รันเครื่องมือ', { input, output: said });
    return undefined;
  }
  // a job: only the person's own AI does it. A try or a draft's test has no such AI: the registered tool answers there, in the box, so that the cases still say something
  if (step.where === 'client' && (at.job || at.context.door === 'mcp')) return byClient(at, step, state, spec, v, inputs, input);
  const off = await whyOff(config);
  if (off) return fails(at, step, state, off, { input, output: off }, { kind: 'tool made' });
  const r = await runTool(config, spec, { inputs, files }, { keepWork: true });
  try {
    const kept: MadeFile[] = [];
    if (r.ok) {
      const round = at.job ? null : (state.tryRound ??= `${at.context.project.id}~${newId('MT')}`); // the project's own: a page of the project may fetch it (routes/m4-work.ts sendTaken made-try)
      if (!at.job) cleanTries(config);
      for (const [output, f] of Object.entries(r.files)) {
        if (at.job) { const name = freeName(config, at.job, f.name), file = keepFile(config, at.job, name, f.path, f.sha256); kept.push({ step: step.id, output, name: file.name, path: outputPath(config, at.job, file.name), kind: f.kind }); }
        else { const dir = triesDir(config, round!), to = path.join(dir, `${step.id}-${output}-${f.name}`); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.copyFileSync(f.path, to); kept.push({ step: step.id, output, name: f.name, path: to, kind: f.kind }); }
      }
    }
    keepRun(db, { company, tool: v.tool, version: v.version, print: v.print, project: at.context.project.id, sort: at.job ? 'job' : 'try', job: at.job ?? null, test: null, inputs, fileShas: {}, outputs: r.outputs, files: r.files, ms: r.ms, ended: r.ended, error: r.error });
    if (!r.ok) return fails(at, step, state, `เครื่องมือ "${spec.name}" (${refText({ id: v.tool, version: v.version })}): ${r.error}`, { input, output: [r.error, r.log].filter(Boolean).join('\n') }, { kind: 'tool made' });
    return give(at, step, state, spec, r.outputs, kept, input);
  } finally { if (r.work) dropWork({ root: r.work }); }
}

function give(at: At, step: MadeToolStep, state: RoundState, spec: ToolSpec, outputs: Record<string, Value>, kept: MadeFile[], input: string): Stop {
  const said = words(outputs, kept, spec), name = `${spec.name} (${step.tool})`;
  state.files = [...(state.files ?? []).filter((f) => f.step !== step.id), ...kept];
  if (step.put === 'answer') { state.draft = said; state.named = []; if (state.bounced) { state.failed = 0; state.bounced = false; } }
  else state.facts = [...state.facts.filter((f) => !(f.name in outputs)), ...spec.outputs.filter((o) => !isFileKind(o.kind)).map((o) => ({ from: name, name: o.id, value: shown(outputs[o.id]) })), ...kept.map((f) => ({ from: name, name: f.output, value: f.name }))];
  at.done(true, `"${spec.name}" ทำเสร็จ${kept.length ? ` ได้ไฟล์ ${kept.map((f) => f.name).join(', ')}` : ''}`, { input, output: said });
  return undefined;
}

/** the person's own AI does it: asked once with the purpose, the inputs and the shape of the answer; what comes back is checked by code like a tool's outputs */
async function byClient(at: At, step: MadeToolStep, state: RoundState, spec: ToolSpec, v: VersionRow, inputs: Record<string, Value>, input: string): Promise<Stop> {
  if (at.context.door !== 'mcp') return fails(at, step, state, REFUSE.client, { input, output: REFUSE.client }, { kind: 'tool made' });
  const properties = Object.fromEntries(spec.outputs.map((o) => [o.id, o.kind === 'number' ? { type: 'number' } : o.kind === 'text' ? { type: 'string' } : {}]));
  const schema = { type: 'object', additionalProperties: false, required: spec.outputs.map((o) => o.id), properties };
  const asked = await at.context.llm.ask({ purpose: 'step', system: `Do one step of a workflow yourself, as the tool "${spec.name}" would: ${spec.purpose}\nAnswer only with the outputs: ${spec.outputs.map((o) => `${o.id} (${o.kind}): ${o.about || o.name}`).join('; ')}.`, prompt: `<input>\n${JSON.stringify(inputs, null, 1)}\n</input>`, schema, model: 'client', effort: '', recordKey: `${refText({ id: v.tool, version: v.version })} ${JSON.stringify(inputs)}` } as never);
  const answer = (asked.answer ?? {}) as Record<string, unknown>, outputs: Record<string, Value> = {};
  for (const o of spec.outputs) {
    const x = answer[o.id];
    if (o.kind === 'number' ? typeof x !== 'number' || !Number.isFinite(x) : o.kind === 'text' ? typeof x !== 'string' || x.length > 100_000 : x === undefined) return fails(at, step, state, `AI ของผู้ใช้ส่ง "${o.name}" ไม่ตรงชนิด (${o.kind})`, { input, output: JSON.stringify(answer).slice(0, 2000) }, { kind: 'tool made' });
    outputs[o.id] = x as Value;
  }
  keepRun(at.context.db, { company: companyOf(at.context.db, at.context.project.id) ?? '', tool: v.tool, version: v.version, print: v.print, project: at.context.project.id, sort: at.job ? 'job' : 'try', job: at.job ?? null, test: null, inputs, fileShas: {}, outputs, files: {}, ms: asked.ms ?? 0, ended: 'client', error: null });
  return give(at, step, state, spec, outputs, [], input);
}
