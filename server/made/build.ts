// The first press, "let it be built and tried": the Tool Builder writes code and its own tests, the independent Evaluator writes tests from the request alone (never the code nor
// the Builder's tests), every test runs in the box and code judges it, and at most 2 repairs follow, which may change the code and never a test. Progress is the trace of a run
// (appAgents/trace.ts) that a person reads while it goes. The agents are server/made/agents.ts (T2); a test gives fakes of its own (useAgents).
import type { Context } from '../context.ts';
import { agentForRole, holderOf, identityOf } from '../appAgents/door.ts';
import { setInUse } from '../appAgents/sets.ts';
import { openRun, type Trace } from '../appAgents/trace.ts';
import { writeIdentity } from '../architect/runtime.ts';
import { joinsOf } from './joins.ts';
import { judge, type Judged } from './judge.ts';
import { keepResult, keepRun, rewrite, setState, toolOf, versionOf, type VersionRow } from './store.ts';
import { forEvaluator, specOf, type Failure, type Test, type ToolSpec, type WriteTests, type WriteTool } from './spec.ts';

export type Agents = { writeTool: WriteTool; writeTests: WriteTests; evidence?: 'live' | 'recorded' | 'simulated' };
let given: Agents | null = null;
/** a test's own agents; null: the app's (server/made/agents.ts) */
export const useAgents = (agents: Agents | null): void => { given = agents; };
async function agentsNow(): Promise<Agents | null> {
  if (given) return given;
  try {
    const m = await import(new URL('./agents.ts', import.meta.url).href) as Partial<Agents>;
    return m.writeTool && m.writeTests ? { writeTool: m.writeTool, writeTests: m.writeTests, evidence: 'live' } : null;
  } catch { return null; }
}
export const NO_AGENTS = 'ยังไม่มี Tool Builder และผู้ตรวจในแอปนี้ จึงยังสร้างเครื่องมือไม่ได้';
export const MOST_REPAIRS = 2;

const running = new Map<string, Promise<void>>();
const key = (company: string, tool: string): string => `${company}\0${tool}`;
export const isRunning = (company: string, tool: string): boolean => running.has(key(company, tool));
/** what a test waits for: the build or repair of this tool that is going on, if any */
export const settled = async (company: string, tool: string): Promise<void> => { await running.get(key(company, tool)); };

/** context carries .user, the person who pressed: the agents (agents.ts) count every real question against the company's limits by them */
type Who = { context: Context; company: string; by: number; tool: string; version: number };

/** runs every test of a version in the box; what each got is kept by print and test plan, and every run is a row */
export async function runTests({ context, company }: Pick<Who, 'context' | 'company'>, v: VersionRow, trace?: Trace, parent?: number): Promise<Judged[]> {
  const spec: ToolSpec = { ...(v.spec as ToolSpec), tests: v.tests }, out: Judged[] = [];
  for (const t of v.tests) {
    const seq = trace?.add({ parent: parent ?? null, kind: 'tool', name: `${t.by} · ${t.name}`, evidence: 'code', state: 'running', input: JSON.stringify(t.given).slice(0, 4000) });
    const j = await judge(context.config, spec, t);
    keepResult(context.db, company, v, t.id, j.passed, j.got, j.ms);
    if (j.result) keepRun(context.db, { company, tool: v.tool, version: v.version, print: v.print, project: context.project.id, sort: 'test', job: null, test: t.id, inputs: Object.fromEntries(Object.entries(t.given).map(([k, x]) => [k, x])), fileShas: {}, outputs: j.result.outputs, files: j.result.files, ms: j.result.ms, ended: j.result.ended, error: j.result.error });
    if (seq) trace!.end(seq, { state: j.passed ? 'done' : 'failed', ms: j.ms, output: `คาด: ${j.expected}\nได้: ${j.got}`.slice(0, 4000) });
    out.push(j);
  }
  return out;
}
const failuresOf = (v: VersionRow, judged: Judged[]): Failure[] => judged.filter((j) => !j.passed).map((j) => { const t = v.tests.find((x) => x.id === j.test)!; return { test: t.id, name: t.name, given: t.given, expected: j.expected, got: j.got }; });
const failWords = (v: VersionRow, judged: Judged[]): string => { const bad = judged.filter((j) => !j.passed); return `ไม่ผ่าน ${bad.length} จาก ${judged.length} ข้อ: ${bad.map((j) => v.tests.find((t) => t.id === j.test)?.name ?? j.test).join(', ')}`; };

/** tests are given an id of their side, so that a Builder's test can never stand in for an Evaluator's */
const sideOf = (tests: Test[], by: Test['by'], prefix: string): Test[] => tests.map((t, i) => ({ ...t, by, id: `${prefix}${i + 1}` }));

/** the build or repair, in the background. mode build: from the proposal · repair: from what failed, with a person's words */
export function start(who: Who, mode: 'build' | 'repair', words = ''): string {
  // the Builder as the set in use seats it, also when it is switched off or stopped: the run then says that it was refused
  const { context, company, tool } = who, { version: set } = setInUse(context.db), builder = holderOf(context.db, 'tool-builder')!, run = openRun(context.db, { place: 'studio', company, project: context.project.id, by: who.by, agent: builder.agent, version: builder.version, team: null, set, evidence: given?.evidence ?? 'live', kept: { tool, version: who.version, mode } });
  const work = (async () => {
    // who writes and who checks, first in the trace. Whether a real AI answers is said by each step, not known here
    try { for (const role of ['tool-builder', 'tool-evaluator']) writeIdentity(run.trace, agentForRole(context.db, role)!, identityOf(context.db, role, { evidence: given?.evidence })); await buildNow(who, mode, words, run.trace); run.finish('done'); }
    catch (error) { setState(context.db, company, tool, who.version, 'built', `สร้างไม่จบ: ${(error as Error).message}`.slice(0, 2000)); run.finish('failed', (error as Error).message); }
    finally { running.delete(key(company, tool)); }
  })();
  running.set(key(company, tool), work);
  return run.id;
}

async function buildNow({ context, company, tool, version }: Who, mode: 'build' | 'repair', words: string, trace: Trace): Promise<void> {
  const { db } = context, agents = await agentsNow();
  const t = toolOf(db, company, tool)!, requirement = [t.requirement, joinsOf(context, company, tool), words && `คำของคนที่กดซ่อม: ${words}`].filter(Boolean).join('\n\n');
  if (!agents) { setState(db, company, tool, version, 'proposed', NO_AGENTS); trace.add({ kind: 'decision', name: 'ไม่มี agent', evidence: 'code', state: 'refused', error: NO_AGENTS }); return; }
  let v = versionOf(db, company, tool, version)!, simulated = v.simulated;
  if (mode === 'build') {
    const proposal = v.spec, step = trace.add({ kind: 'decision', name: 'กดให้สร้างและลอง', evidence: 'code', state: 'done' });
    const wrote = await agents.writeTool(context, { spec: { ...proposal, tests: [] }, requirement }, trace as never);
    const checked = await agents.writeTests(context, { spec: forEvaluator(proposal), requirement }, trace as never);
    simulated = Boolean(wrote.simulated || checked.simulated);
    const person = v.tests.filter((x) => x.by === 'person');
    const tests = [...sideOf(wrote.tests ?? [], 'builder', 'b'), ...sideOf(checked.tests ?? [], 'evaluator', 'e'), ...person];
    const read = specOf({ ...proposal, code: wrote.code, tests }, 'must');
    if (read.wrong !== null) { setState(db, company, tool, version, 'refused', `สิ่งที่ Tool Builder หรือผู้ตรวจเขียนใช้ไม่ได้: ${read.wrong}`); trace.end(step, { state: 'failed', error: read.wrong }); return; }
    rewrite(db, company, tool, version, read.spec as ToolSpec, { madeBy: 'builder', simulated, repairs: 0 });
    setState(db, company, tool, version, 'built');
    v = versionOf(db, company, tool, version)!;
  }
  let judged = await runTests({ context, company }, v, trace);
  for (let n = 1; judged.some((j) => !j.passed) && n <= MOST_REPAIRS; n++) {
    const step = trace.add({ kind: 'decision', name: `ซ่อมครั้งที่ ${n}`, evidence: 'code', state: 'running', input: failWords(v, judged) });
    const spec = v.spec as ToolSpec, wrote = await agents.writeTool(context, { spec: { ...spec, tests: v.tests.filter((x) => x.by !== 'evaluator') }, requirement, failures: failuresOf(v, judged), before: spec.code }, trace as never);
    simulated ||= Boolean(wrote.simulated);
    const read = specOf({ ...spec, code: wrote.code, tests: v.tests }, 'must'); // the tests stay as they are: a repair changes code, never a test
    if (read.wrong !== null) { trace.end(step, { state: 'failed', error: read.wrong }); break; }
    rewrite(db, company, tool, version, read.spec as ToolSpec, { simulated, repairs: v.repairs + 1 });
    v = versionOf(db, company, tool, version)!;
    trace.end(step, { state: 'done' });
    judged = await runTests({ context, company }, v, trace);
  }
  const ok = judged.length > 0 && judged.every((j) => j.passed);
  setState(db, company, tool, version, ok ? 'tested' : 'built', ok ? null : judged.length ? failWords(v, judged) : 'ยังไม่มีการทดสอบ');
  trace.add({ kind: 'check', name: ok ? 'ผ่านทุกข้อ' : 'ยังไม่ผ่าน', evidence: 'code', state: ok ? 'done' : 'failed', output: ok ? `${judged.length} ข้อ` : failWords(v, judged) });
}
