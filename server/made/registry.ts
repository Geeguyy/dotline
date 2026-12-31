// The made tools of a company as the API gives them (routes/made.ts): list, one tool, propose, the two presses (build, register), a person's own code, repair, off.
// Always inside a project; the tool belongs to the company of that project, and a tool of another company is "not found" like one that does not exist.
// Presses on a tool are made in the project that proposed it; every other project of the company sees it, and may use a registered version.
import fs from 'node:fs';
import path from 'node:path';
import { companyOf, roleIn } from '../access.ts';
import { record } from '../audit.ts';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { listVersions } from '../versions.ts';
import { Refusal } from '../util.ts';
import { isRunning, runTests, start } from './build.ts';
import { machineOf } from './box.ts';
import { probe, whyOff } from './probe.ts';
import { cleanWords } from './run.ts';
import { forEvaluator, printOf, refOf, refText, REFUSE, specOf, STATE_WORDS, type Proposal, type Row, type ToolSpec } from './spec.ts';
import { addApproval, addTool, addVersion, allPassed, approvalsOf, markRegistered, newestOf, resultsOf, rewrite, runsOf, setState, switchOff, toolOf, toolsOf, versionOf, versionsOf, type ToolRow, type VersionRow } from './store.ts';

const companyIn = (context: Context): string => { const c = companyOf(context.db, context.project.id); if (!c) throw new Refusal('ไม่พบโปรเจกต์นี้', 404); return c; };
function mustTool(context: Context, id: string): { company: string; tool: ToolRow } {
  const company = companyIn(context), tool = toolOf(context.db, company, String(id));
  if (!tool) throw new Refusal(REFUSE.unknown, 404);
  return { company, tool };
}
/** a press on a tool is made where it was proposed: there it is somebody's work, the other projects only use it */
function here(context: Context, tool: ToolRow): void {
  if (tool.project !== context.project.id) throw new Refusal('เครื่องมือนี้เสนอในโปรเจกต์อื่น กดได้ในโปรเจกต์นั้น ที่นี่ใช้รุ่นที่ลงทะเบียนแล้วได้อย่างเดียว', 403);
}
const wrongBody = (wrong: string): never => { throw new Refusal(wrong, 400); };

/** the projects and flows of the company that name a version of this tool, as this person may see them: a live version, a kept one, or the draft */
function usedBy(context: Context, user: User, company: string, id: string): string[] {
  const out: string[] = [], named = (steps: unknown): number[] => (Array.isArray(steps) ? steps : []).map((s) => refOf((s as { tool?: string })?.tool)).filter((r) => r?.id === id).map((r) => r!.version);
  for (const p of context.projects()) {
    if (companyOf(context.db, p.id) !== company || !roleIn(context.db, user, p.id)) continue;
    const seen = new Set<number>();
    try { for (const v of fs.existsSync(p.workflowDir) ? listVersions(p.workflowDir) : []) for (const n of named(v.flow?.steps)) if (!seen.has(n)) { seen.add(n); out.push(`${p.name} · ${v.id} · รุ่น ${n}`); } } catch { /* a folder that cannot be read names nothing */ }
    try { const draft = JSON.parse(fs.readFileSync(path.join(p.dir, 'draft', 'flow.json'), 'utf8')); for (const n of named(draft.steps)) out.push(`${p.name} · ร่าง · รุ่น ${n}`); } catch { /* no draft */ }
  }
  return [...new Set(out)];
}
function rowOf(context: Context, user: User, company: string, t: ToolRow, v: VersionRow = newestOf(context.db, company, t.id)!): Row {
  const { passed, of } = allPassed(context.db, company, v), registered = versionsOf(context.db, company, t.id).filter((x) => x.registeredAt).map((x) => x.version);
  const state = t.offAt ? 'off' : isRunning(company, t.id) ? 'building' : v.state;
  return { id: t.id, name: v.spec.name, purpose: v.spec.purpose, version: v.version, state, print: v.print, passed, of, usedBy: usedBy(context, user, company, t.id), simulated: v.simulated, ...(v.why || t.offWhy ? { why: t.offWhy ?? v.why ?? '' } : {}), registered, stateWords: STATE_WORDS[state] } as Row;
}

// ---------- reading ----------

export async function listMade(context: Context, user: User) {
  const company = companyIn(context), why = await whyOff(context.config);
  return { on: why === null, why, tools: toolsOf(context.db, company).map((t) => rowOf(context, user, company, t)) };
}
export async function madePage(context: Context, user: User, id: string, versionAsked?: string | null) {
  const { company, tool } = mustTool(context, id), versions = versionsOf(context.db, company, tool.id);
  const v = versionAsked ? versions.find((x) => x.version === Number(versionAsked)) : versions.at(-1);
  if (!v) throw new Refusal('ไม่พบรุ่นนี้', 404);
  const results = resultsOf(context.db, company, v), before = versions.filter((x) => x.version < v.version && x.registeredAt).at(-1);
  return {
    tool: { ...v.spec, tests: undefined, state: rowOf(context, user, company, tool, v).state, why: tool.offWhy ?? v.why, simulated: v.simulated, requirement: tool.requirement, project: tool.project, print: v.print, testsPrint: v.testsPrint },
    row: rowOf(context, user, company, tool, v),
    versions: versions.map((x) => ({ version: x.version, print: x.print, state: x.state, registered: Boolean(x.registeredAt), at: x.at, madeBy: x.madeBy, simulated: x.simulated })),
    tests: v.tests.map((t) => { const r = results.find((x) => x.test === t.id); return { ...t, got: r?.got ?? null, passed: r ? r.passed : null, ms: r?.ms ?? null }; }),
    runs: runsOf(context.db, company, tool.id).map((r) => ({ ...r, error: r.error && cleanWords(r.error) })),
    approvals: approvalsOf(context.db, company, tool.id),
    on: (await whyOff(context.config)) === null,
    ...(before ? { diff: { from: before.version, lines: diffLines((before.spec as ToolSpec).code ?? '', (v.spec as ToolSpec).code ?? '') } } : {}),
  };
}
/** the lines of code that are not in the other version, each with + or - */
function diffLines(a: string, b: string): string[] {
  const was = a.split('\n'), now = b.split('\n'), out: string[] = [];
  for (const l of was) if (!now.includes(l)) out.push(`- ${l}`);
  for (const l of now) if (!was.includes(l)) out.push(`+ ${l}`);
  return out.slice(0, 400);
}

// ---------- the presses ----------

export function propose(context: Context, user: User, body: Record<string, unknown>) {
  const company = companyIn(context), raw = (body.spec && typeof body.spec === 'object' ? body.spec : body) as Record<string, unknown>;
  const read = specOf({ ...pinned(context, raw), code: undefined, version: 1 }, 'may');
  if (read.wrong !== null) return wrongBody(read.wrong);
  const spec = read.spec as Proposal;
  if (toolOf(context.db, company, spec.id)) throw new Refusal(`มีเครื่องมือรหัส ${spec.id} ในบริษัทนี้แล้ว ใช้รหัสอื่น หรือเปิดเครื่องมือนั้นแล้วทำรุ่นใหม่`, 409);
  const requirement = typeof body.requirement === 'string' ? body.requirement.trim().slice(0, 20_000) : '';
  addTool(context.db, company, context.project.id, user.id, { ...spec, tests: (spec.tests ?? []).map((t) => ({ ...t, by: 'person' as const })) }, requirement);
  record(context.db, user, 'made.propose', spec.id, { project: context.project.id, print: printOf(spec) });
  return rowOf(context, user, company, toolOf(context.db, company, spec.id)!);
}

/** a tool wanted by the Architect (architect/draft.ts wantedOf) names its programs by name and no runtime: this machine's exact versions are written in (box.ts machineOf), so that the print names what really runs.
 *  A runtime or a program version that was sent stays as it was; without a machine there is nothing to pin, and the refusal says why */
function pinned(context: Context, raw: Record<string, unknown>): Record<string, unknown> {
  const names = Array.isArray(raw.programs) && raw.programs.some((p) => typeof p === 'string'), seconds = typeof raw.seconds === 'number' && !raw.limits ? { limits: { seconds: raw.seconds } } : {};
  if (raw.runtime && !names) return { ...raw, ...seconds };
  const machine = machineOf(context.config);
  if ('why' in machine) throw new Refusal(machine.why, 409);
  const programs = (Array.isArray(raw.programs) ? raw.programs : []).map((p) => {
    if (typeof p !== 'string') return p;
    const found = machine.programs[p as keyof typeof machine.programs];
    if (!found) throw new Refusal(`เครื่องนี้ไม่มี ${String(p).slice(0, 30)} ที่บอกไว้ใน madeTools.programs เครื่องมือนี้จึงยังเสนอไม่ได้`, 409);
    return { name: found.name, version: found.version };
  });
  const { seconds: _s, why: _w, refused: _r, from: _f, ...rest } = raw;
  return { ...rest, runtime: raw.runtime ?? machine.runtime, programs, ...seconds };
}

/** the first press: names the print of the proposal (or of the version as it is now) it says yes to */
export function build(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { company, tool } = mustTool(context, id); here(context, tool);
  const v = newestOf(context.db, company, tool.id)!;
  if (tool.offAt) throw new Refusal(REFUSE.switchedOff(tool.id), 409);
  if (isRunning(company, tool.id)) throw new Refusal('กำลังสร้างอยู่แล้ว รอให้จบก่อน', 409);
  if (v.registeredAt) throw new Refusal('รุ่นนี้ลงทะเบียนแล้วและไม่เปลี่ยนอีก ทำรุ่นใหม่ด้วยการแก้โค้ด', 409);
  if (body.print !== undefined ? String(body.print) !== v.print : Number(body.version) !== v.version) throw new Refusal(REFUSE.otherPrint, 409);
  addApproval(context.db, company, tool.id, v.version, v.print, 'build', user.id);
  record(context.db, user, 'made.build', tool.id, { version: v.version, print: v.print });
  setState(context.db, company, tool.id, v.version, 'building');
  return { runId: start({ context: { ...context, user } as Context, company, by: user.id, tool: tool.id, version: v.version }, 'build') };
}

export function repair(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { company, tool } = mustTool(context, id); here(context, tool);
  const v = newestOf(context.db, company, tool.id)!;
  if (isRunning(company, tool.id)) throw new Refusal('กำลังสร้างอยู่แล้ว รอให้จบก่อน', 409);
  if (v.registeredAt || !(v.spec as ToolSpec).code) throw new Refusal(v.registeredAt ? 'รุ่นนี้ลงทะเบียนแล้ว ซ่อมไม่ได้ ทำรุ่นใหม่ด้วยการแก้โค้ด' : 'ยังไม่มีโค้ดให้ซ่อม กดให้สร้างก่อน', 409);
  const words = typeof body.words === 'string' ? body.words.trim().slice(0, 4000) : '';
  addApproval(context.db, company, tool.id, v.version, v.print, 'repair', user.id, words || null);
  record(context.db, user, 'made.repair', tool.id, { version: v.version, print: v.print });
  setState(context.db, company, tool.id, v.version, 'building');
  return { runId: start({ context: { ...context, user } as Context, company, by: user.id, tool: tool.id, version: v.version }, 'repair', words) };
}

/** a person's own code: of a registered version a new one, of another the same version with a new print; all tests again, and nothing approved of the old print stands */
export async function code(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { company, tool } = mustTool(context, id); here(context, tool);
  const v = newestOf(context.db, company, tool.id)!;
  if (isRunning(company, tool.id)) throw new Refusal('กำลังสร้างอยู่แล้ว รอให้จบก่อน', 409);
  if (typeof body.code !== 'string') return wrongBody('ยังไม่มีโค้ด (code)');
  if (String(body.from ?? '') !== v.print) throw new Refusal('โค้ดนี้แก้จากรุ่นที่ไม่ใช่รุ่นล่าสุด (from ไม่ตรง) เปิดหน้าใหม่แล้วแก้อีกครั้ง', 409);
  const read = specOf({ ...v.spec, code: body.code, tests: v.tests }, 'must');
  if (read.wrong !== null) return wrongBody(read.wrong);
  const spec = read.spec as ToolSpec;
  const n = v.registeredAt || v.state === 'off' ? addVersion(context.db, company, tool.id, spec, 'person', v.simulated) : (rewrite(context.db, company, tool.id, v.version, spec, { madeBy: 'person' }), v.version);
  const now = versionOf(context.db, company, tool.id, n)!;
  addApproval(context.db, company, tool.id, n, now.print, 'code', user.id);
  record(context.db, user, 'made.code', tool.id, { version: n, print: now.print, from: v.print });
  setState(context.db, company, tool.id, n, 'building');
  const judged = await runTests({ context, company }, now);
  const ok = judged.length > 0 && judged.every((j) => j.passed);
  setState(context.db, company, tool.id, n, ok ? 'tested' : 'built', ok ? null : `ไม่ผ่าน ${judged.filter((j) => !j.passed).length} จาก ${judged.length} ข้อ`);
  return rowOf(context, user, company, tool, versionOf(context.db, company, tool.id, n)!);
}

/** the second press: only a print whose every test passed, with an Evaluator's tests, nothing of a stand-in, and the box found closed just now */
export async function register(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { company, tool } = mustTool(context, id); here(context, tool);
  const v = newestOf(context.db, company, tool.id)!;
  if (tool.offAt) throw new Refusal(REFUSE.switchedOff(tool.id), 409);
  if (String(body.print ?? '') !== v.print) throw new Refusal(REFUSE.otherPrint, 409);
  if (v.registeredAt) throw new Refusal('รุ่นนี้ลงทะเบียนแล้ว', 409);
  if (isRunning(company, tool.id) || v.state === 'building') throw new Refusal('กำลังสร้างอยู่ รอให้จบก่อน', 409);
  if (v.simulated) throw new Refusal(REFUSE.simulated, 409);
  const evaluator = v.tests.filter((t) => t.by === 'evaluator');
  if (evaluator.length < 3 || !evaluator.some((t) => t.expect.some((e) => e.of === 'error'))) throw new Refusal(`${REFUSE.noEvaluator} (ต้องมีอย่างน้อย 3 ข้อ และมีข้อที่ต้องพังอย่างชัดเจน)`, 409);
  if (!allPassed(context.db, company, v).all) throw new Refusal(REFUSE.notTested, 409);
  const p = await probe(context.config);
  if (!p.closed) throw new Refusal(p.why ?? REFUSE.probeOpen('?'), 409);
  markRegistered(context.db, company, tool.id, v.version, user.id);
  addApproval(context.db, company, tool.id, v.version, v.print, 'register', user.id);
  record(context.db, user, 'made.register', tool.id, { version: v.version, print: v.print });
  // the steps of the company's drafts that waited for this tool name the registered version now, by code (architect/bind.ts); what changed is said beside the row
  const { bindEverywhere } = await import('../architect/bind.ts');
  const bound = bindEverywhere(context, user, refText({ id: tool.id, version: v.version }));
  return { ...rowOf(context, user, company, tool, versionOf(context.db, company, tool.id, v.version)!), bound };
}

/** off: no flow may use any version any more; a live flow that names it says so when it comes to the step, and a finished job stays readable */
export function off(context: Context, user: User, id: string, body: Record<string, unknown>) {
  const { company, tool } = mustTool(context, id); here(context, tool);
  const why = typeof body.why === 'string' ? body.why.trim().slice(0, 400) : '';
  if (!why) return wrongBody('บอกเหตุผลที่ปิดใช้ (why) คนที่ใช้เครื่องมือนี้จะอ่านบรรทัดนี้');
  const v = newestOf(context.db, company, tool.id)!;
  switchOff(context.db, company, tool.id, why);
  addApproval(context.db, company, tool.id, v.version, v.print, 'off', user.id, why);
  record(context.db, user, 'made.off', tool.id, { why });
  return rowOf(context, user, company, toolOf(context.db, company, tool.id)!);
}

export const evaluatorSees = forEvaluator;
