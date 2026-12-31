// The two agents of a made tool, behind the seam the core calls (server/made/spec.ts WriteTool, WriteTests): the Tool Builder writes the code and its own tests, the Tool Evaluator writes tests of its own
// from the spec and the requirement alone. Both are app agents with versions (agents/tool-builder, agents/tool-evaluator), asked in the version the app uses now, a bounded number of times, every question in
// the trace with agent, version, model, time and tokens. What comes back is read by code (spec.ts specOf): a form that is not right is told once and asked again, then refused with the words.
// The Evaluator's question is made from forEvaluator(spec): it can hold neither the code nor the Builder's tests, whatever the caller passes. No AI gives a mark here; code runs the tests (judge.ts).
// The stand-in (no AI) answers by code, the same every time, and what it made says simulated: true, which can never be registered (CONTRACT-TOOLS.md).
import type { AskRequest, AskResult, Route } from '../ai/types.ts';
import type { User } from '../auth.ts';
import { agentForRole, ofAgent, whyNot } from '../appAgents/door.ts';
import type { Agent } from '../appAgents/shelf.ts';
import { askOnce, blockOf, wayOf } from '../architect/ask.ts';
import type { Context } from '../context.ts';
import { companyInHand } from '../companyScope.ts';
import { Refusal } from '../util.ts';
import { EXPECTS, forEvaluator, isFileKind, specOf, type Failure, type Input, type Proposal, type Test, type TraceLike, type WriteTests, type WriteTestsIn, type WriteTool, type WriteToolIn } from './spec.ts';

export const BUILDER = 'tool-builder', EVALUATOR = 'tool-evaluator';
/** at most this many questions for one writing: the first, and once more when the form was not right */
export const MOST_ASKS = 2;
export const MOST_TESTS_WRITTEN = 8;
export const SORTS = ['usual', 'edge', 'wrong'] as const;
type Sort = (typeof SORTS)[number];

/** a context of the core may carry the person who pressed: then every real question is counted and held against the limits of the company (askOnce); without one only the stand-in may answer */
export type Asker = Context & { user?: User | null };
type Spec = WriteTestsIn['spec'];

// ---------- the forms: made for this one tool, so that an id can only be one that is there ----------

const text = { type: 'string' }, obj = (properties: Record<string, object>, description?: string): object => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties, ...(description ? { description } : {}) });
const MAKE = obj({ make: { type: 'string', enum: ['video', 'sound'] }, seconds: { type: 'number', description: 'more than 0, at most 60' } });
/** what a test may be given: by the kind of each input. A json value and a value that is left out are words (JSON text, or empty), read by code */
function givenSchema(spec: Spec): object {
  return obj(Object.fromEntries(spec.inputs.map((p: Input) => [p.id, isFileKind(p.kind) ? { anyOf: [MAKE, { type: 'null' }], description: `${p.name}: a file the app makes, or null for none` } : { ...text, description: `${p.name} (${p.kind}): ${p.kind === 'text' ? 'the text' : 'JSON text of the value'}; empty for none` }])));
}
export function testsSchema(spec: Spec): object {
  const expect = obj({ of: { type: 'string', enum: [...spec.outputs.map((o) => o.id), 'error'] }, is: { type: 'string', enum: EXPECTS }, value: { ...text, description: 'JSON text of the expected value; empty for exists and for fails with no words' }, within: { type: 'number', description: 'for near and seconds; else 0' } });
  return { type: 'array', items: obj({ sort: { type: 'string', enum: [...SORTS] }, name: { ...text, description: 'why this test exists, in a few words' }, given: givenSchema(spec), expect: { type: 'array', items: expect } }) };
}
const BUILT = (spec: Spec): object => obj({ code: { ...text, description: 'the whole Python file: def run(inputs: dict, files: dict, out: str) -> dict' }, tests: testsSchema(spec), notes: { ...text, description: 'what a person who reads the code should know, in one or two sentences' } });
const TESTS = (spec: Spec): object => obj({ tests: testsSchema(spec) });

// ---------- the questions ----------

const specText = (spec: Spec): string => JSON.stringify({ id: spec.id, name: spec.name, purpose: spec.purpose, inputs: spec.inputs, outputs: spec.outputs, language: spec.language, runtime: spec.runtime, programs: spec.programs, limits: spec.limits }, null, 1);
const failedText = (failures: Failure[]): string => failures.slice(0, 20).map((f) => `${f.test} ${f.name}\n  given: ${JSON.stringify(f.given).slice(0, 600)}\n  expected: ${f.expected.slice(0, 600)}\n  got: ${f.got.slice(0, 1200)}`).join('\n');
/** the one question to the Builder; the same words for the core and for whoever measures or tries it */
export function builderAsk(agent: Agent, asked: WriteToolIn) {
  const spec = specOnly(asked.spec), repair = Boolean(asked.failures?.length);
  const prompt = [blockOf('tool', specText(spec)), blockOf('requirement', asked.requirement || 'none given'), asked.before ? blockOf('before', asked.before) : null, repair ? blockOf('failed', failedText(asked.failures!)) : null,
    repair ? 'Mend the code of <before> so that the tests of <failed> pass. Give the tests you were given back unchanged; code keeps them as they were in any case.' : 'Write the code and your own tests.'].filter(Boolean).join('\n\n');
  return { purpose: BUILDER, system: agent.parts.system, prompt, schema: BUILT(spec) };
}
/** the one question to the Evaluator. It is made from purpose, inputs, outputs and the requirement only: neither code nor the Builder's tests can stand in it */
export function evaluatorAsk(agent: Agent, asked: WriteTestsIn) {
  const spec = specOnly(asked.spec);
  return { purpose: EVALUATOR, system: agent.parts.system, prompt: [blockOf('tool', specText(spec)), blockOf('requirement', asked.requirement || 'none given'), `Write at least one test of each sort (${SORTS.join(', ')}), at most ${MOST_TESTS_WRITTEN}.`].join('\n\n'), schema: TESTS(spec) };
}
/** whatever was passed: purpose, inputs and outputs, never code nor tests */
export const specOnly = (spec: Proposal | Spec): Spec => forEvaluator({ ...(spec as Proposal), tests: [] });

// ---------- reading what came back ----------

const parse = (v: unknown): unknown => { if (typeof v !== 'string') return v; const t = v.trim(); if (!t) return undefined; try { return JSON.parse(t); } catch { return t; } };
/** what "contains" looks for is words, also when they read as a number or a list ("0.30"): only the quotes of JSON text come off. 28 Dec: a whole answer of 22,000 tokens was thrown away for one such value */
const wordOf = (v: unknown): string => { const p = parse(v); return typeof p === 'string' ? p : String(v).trim(); };
/** the tests of an answer as spec.ts holds them, or what is wrong with them. sorts: which of usual, edge, wrong are there */
export function readTests(raw: unknown, spec: Spec, by: Test['by']): { tests: Test[]; sorts: Sort[]; wrong: string | null } {
  const list = Array.isArray(raw) ? raw.slice(0, MOST_TESTS_WRITTEN) : [], sorts: Sort[] = [];
  const tests = list.map((t: any, i: number): Record<string, unknown> => {
    const sort = SORTS.includes(t?.sort) ? t.sort as Sort : 'usual'; if (!sorts.includes(sort)) sorts.push(sort);
    const given = Object.fromEntries(spec.inputs.flatMap((p) => { const v = t?.given?.[p.id]; if (v === null || v === undefined || v === '') return []; return [[p.id, isFileKind(p.kind) ? v : p.kind === 'text' ? String(v) : parse(v)]]; }));
    const expect = (Array.isArray(t?.expect) ? t.expect : []).map((e: any) => ({ of: e?.of, is: e?.is, ...(parse(e?.value) === undefined ? {} : { value: e.is === 'contains' ? wordOf(e.value) : parse(e.value) }), ...(e?.is === 'near' || e?.is === 'seconds' ? { within: Number(e?.within) || 0 } : {}) }));
    return { id: `${by === 'evaluator' ? 'e' : 'b'}${i + 1}`, name: `${sort}: ${String(t?.name ?? '').trim().slice(0, 100) || `test ${i + 1}`}`, by, given, expect };
  });
  if (!tests.length) return { tests: [], sorts, wrong: 'there is no test' };
  const read = specOf({ ...spec, tests }, 'may');
  if (read.wrong !== null) return { tests: [], sorts, wrong: read.wrong };
  return { tests: read.spec!.tests, sorts, wrong: null };
}
/** the code and tests of the Builder, or what is wrong. A whole spec with this code must stand (spec.ts specOf) */
export function readBuilt(raw: unknown, spec: Spec, keep: Test[] | null): { code: string; tests: Test[]; wrong: string | null } {
  const a = (raw ?? {}) as Record<string, unknown>, code = typeof a.code === 'string' ? a.code.replaceAll('\r\n', '\n') : '';
  const tests = keep ? { tests: keep, wrong: null } : readTests(a.tests, spec, 'builder');
  if (tests.wrong) return { code: '', tests: [], wrong: tests.wrong };
  const read = specOf({ ...spec, code, tests: tests.tests }, 'must');
  return read.wrong !== null ? { code: '', tests: [], wrong: read.wrong } : { code, tests: tests.tests, wrong: null };
}
/** what the Evaluator must give at least: one usual case, one edge, one wrong input that must fail */
export function evaluatorLacks(tests: Test[], sorts: Sort[]): string | null {
  const missing = SORTS.filter((s) => !sorts.includes(s));
  if (missing.length) return `there is no test of the sort ${missing.join(', ')}`;
  if (!tests.some((t) => t.expect.some((e) => e.of === 'error' && e.is === 'fails'))) return 'no test expects the tool to fail on a wrong input (of "error", is "fails")';
  return null;
}

// ---------- asking ----------

const STAND_IN: Route = { brand: 'claude', way: 'stand-in' };
/** the agent the set in use seats in this role, in its version; switched off, stopped, or not for this person: refused in words */
function agentFor(context: Asker, id: string): Agent {
  const company = companyInHand() ?? context.user?.companyId ?? context.project?.company;
  if (context.user && company) { const no = whyNot(context.db, id, context.user, company); if (no) throw new Refusal(no, 409); }
  return agentForRole(context.db, id)!;
}
/** asks one agent at most MOST_ASKS times; each question and its answer stand in the trace, and a form that is not right is told back once */
async function bounded<T>(context: Asker, agent: Agent, request: { purpose: string; system: string; prompt: string; schema: object }, trace: TraceLike, read: (answer: unknown) => { got: T | null; wrong: string | null }, standIn: () => Record<string, unknown>): Promise<{ got: T; simulated: boolean; asks: AskResult[] }> {
  const route = wayOf(context), simulated = route.way === 'stand-in', asks: AskResult[] = [];
  if (!simulated && !context.user) throw new Refusal('ถาม AI จริงได้เมื่อรู้ว่าใครกด จึงยังไม่ได้ถาม', 409);
  let again = '';
  for (let n = 0; n < MOST_ASKS; n++) {
    const prompt = again ? `${request.prompt}\n\n${blockOf('again', `The answer before could not be used: ${again}. Fill in the form again, whole.`)}` : request.prompt;
    const seq = trace.add({ kind: 'agent', name: agent.id, agent: agent.id, version: agent.version, model: simulated ? null : agent.model, evidence: simulated ? 'simulated' : 'live', state: 'running', input: `${request.system}\n\n${prompt}` });
    try {
      const full = { ...ofAgent(agent), recordKey: '', recordedDir: '', ...request, prompt } as unknown as AskRequest;
      const got = simulated ? standInAnswer(standIn) : await askOnce(context, context.user!, 'try', agent, { ...full, route });
      asks.push(got);
      const r = read(got.answer);
      trace.end(seq, { state: r.wrong ? 'failed' : 'done', output: JSON.stringify(got.answer).slice(0, 200_000), model: got.mode === 'stand-in' ? null : got.model, evidence: got.mode === 'stand-in' ? 'simulated' : got.mode === 'recorded' ? 'recorded' : 'live', ms: Math.round(got.ms), tokensIn: got.tokensIn, tokensOut: got.tokensOut, ...(r.wrong ? { error: r.wrong } : {}) });
      if (!r.wrong && r.got !== null) return { got: r.got, simulated: simulated || got.mode === 'stand-in', asks };
      again = r.wrong ?? 'the form was empty';
    } catch (error) { trace.end(seq, { state: 'failed', error: String((error as Error)?.message ?? error).slice(0, 500) }); throw error; }
  }
  throw new Refusal(`${agent.id === BUILDER ? 'Tool Builder' : 'Tool Evaluator'} ตอบไม่ตรงแบบ ${MOST_ASKS} ครั้ง จึงหยุด: ${again}`, 502);
}
const standInAnswer = (make: () => Record<string, unknown>): AskResult => { const at = performance.now(), answer = make(); return { answer, tokensIn: 0, tokensOut: 0, ms: performance.now() - at, mode: 'stand-in', brand: 'claude', model: '', effort: '', note: 'ตัวแทนในเครื่อง ไม่ใช่ AI', command: '', sent: { system: '', prompt: '' } } as unknown as AskResult; };

/** the Builder: code and its own tests, or a repair of the code from the failures, the tests unchanged */
export const writeTool: WriteTool = async (ctx, asked, trace) => {
  const context = ctx as Asker, agent = agentFor(context, BUILDER), spec = specOnly(asked.spec), repair = Boolean(asked.failures?.length);
  // in a repair the tests stay: a repair may change code, never a test (CONTRACT-TOOLS.md Evaluator)
  const keep = repair ? (asked.spec.tests ?? []).filter((t) => t.by === 'builder') : null;
  const r = await bounded(context, agent, builderAsk(agent, asked), trace, (a) => { const b = readBuilt(a, spec, keep); return { got: b.wrong ? null : b, wrong: b.wrong }; }, () => standInBuilder(spec, keep, asked.before));
  return { code: r.got.code, tests: r.got.tests, ...(r.simulated ? { simulated: true } : {}) };
};
/** the Evaluator: tests of its own, from the spec and the requirement alone */
export const writeTests: WriteTests = async (ctx, asked, trace) => {
  const context = ctx as Asker, agent = agentFor(context, EVALUATOR), spec = specOnly(asked.spec);
  const r = await bounded(context, agent, evaluatorAsk(agent, { spec, requirement: asked.requirement }), trace, (a) => { const t = readTests((a as Record<string, unknown>)?.tests, spec, 'evaluator'), lack = t.wrong ?? evaluatorLacks(t.tests, t.sorts); return { got: lack ? null : t.tests, wrong: lack }; }, () => standInEvaluator(spec));
  return { tests: r.got, ...(r.simulated ? { simulated: true } : {}) };
};

// ---------- the stand-in: by code, no AI. It shows that the way goes through; whether a tool works it cannot show ----------

const sample = (p: Input): unknown => (isFileKind(p.kind) ? (p.kind === 'sound' ? { make: 'sound', seconds: 2 } : { make: 'video', seconds: 2 }) : p.kind === 'number' ? '3' : p.kind === 'json' ? '[]' : 'sample text');
/** tests laid by code from the kinds alone: every output exists for a usual input; the shortest file or an optional input left out; a required input left out must fail */
export function standInEvaluator(spec: Spec, sortOf: 'evaluator' | 'builder' = 'evaluator'): Record<string, unknown> {
  const all = Object.fromEntries(spec.inputs.map((p) => [p.id, sample(p)])), exists = spec.outputs.map((o) => ({ of: o.id, is: 'exists', value: '', within: 0 })), must = spec.inputs.find((p) => p.must);
  const edge = Object.fromEntries(spec.inputs.flatMap((p) => (!p.must ? [] : [[p.id, isFileKind(p.kind) ? { make: p.kind === 'sound' ? 'sound' : 'video', seconds: 0.5 } : sample(p)]])));
  const tests = [{ sort: 'usual', name: `every output for a usual input (written by code, ${sortOf === 'builder' ? 'not by the Builder' : 'not by the Evaluator'})`, given: all, expect: exists }, { sort: 'edge', name: 'the shortest input the spec allows, optional inputs left out', given: edge, expect: exists }, ...(must ? [{ sort: 'wrong', name: `"${must.name}" left out must fail`, given: Object.fromEntries(Object.entries(all).filter(([id]) => id !== must.id)), expect: [{ of: 'error', is: 'fails', value: '', within: 0 }] }] : [])];
  return { tests };
}
export function standInBuilder(spec: Spec, keep: Test[] | null, before?: string): Record<string, unknown> {
  const code = before?.includes('def run(') ? before : `# Written by the stand-in of this app, not by an AI. It does not do the work: it refuses plainly, so that nothing it gives is taken for a result.\ndef run(inputs, files, out):\n    raise ValueError("no AI wrote this tool yet (stand-in)")\n`;
  return { code, tests: keep ? [] : (standInEvaluator(spec, 'builder').tests as unknown[]), notes: 'stand-in' };
}
