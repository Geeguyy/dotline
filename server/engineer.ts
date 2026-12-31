// What the engineer pages read and change: the plan, the workflow and its versions, tests and Brain.
import { agentAt, inJob, pinOf, whyNotPin } from './appAgents/door.ts';
import type { User } from './auth.ts';
import { listNotes } from './brain.ts';
import { checkBanned, checkLength, judgeReply } from './checks.ts';
import type { Context } from './context.ts';
import { datasetOf, evalNeed, latestEval, notCovered, runEvals, scoreOf } from './evals.ts';
import { flowOf, readCases, readFlow, readMap, readStories } from './project.ts';
import { withinLimits } from './quota.ts';
import { lastReview } from './reviews.ts';
import { costOf, priceForAnswer } from './settings.ts';
import { Refusal, nowIso } from './util.ts';
import type { PlanMap } from './plan.ts';
import { aiFor, createVersion, getLive, getVersion, listVersions, workingVersion, writeLive, type WorkflowConfig } from './versions.ts';
import { executeSteps, messageOf, roundNeed, type Execution, type StepOutcome } from './workflow.ts';
import { counted } from './usage.ts';
import { MAX_TRIES } from './queue.ts';
import { MAX_MESSAGE } from './jobs.ts';
import { mustBeOpen } from './access.ts';
import { maskPersonalInfo } from './pii.ts';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { record } from './audit.ts';
import { evidenceEnough, onTrial } from './releasePolicy.ts';
import { tryDraft } from './draftRun.ts';
import { agentsAsked, checkedBy } from './flowDiff.ts';
import { heldCount } from './compare/holdout.ts';
import { importantLost, keepMarks, lostWords } from './important.ts';

export function workflowDetail(context: Context) {
  const { project } = context;
  const live = getLive(context.db, project.workflowDir);
  const current = Object.fromEntries(listNotes(project.brainDir).map((n) => [n.name, n.hash]));
  return {
    id: project.workflowId,
    limits: { aiTimeoutMs: context.config.aiTimeoutMs, tries: MAX_TRIES, maxMessage: MAX_MESSAGE }, // what the code holds for every version; the Harness tab says where
    flow: readFlow(project),
    live,
    versions: listVersions(project.workflowDir).reverse().map((v) => ({
      ...v,
      isLive: v.id === live.version, onTrial: v.id === live.version && live.trial === true,
      // a version keeps the notes it was made with; this says if Brain has moved on since
      notesChanged: Object.entries(v.notes).filter(([name, note]) => current[name] !== note.hash).map(([name]) => name),
      test: testOf(context, v.id),
      review: lastReview(context, v.id),
    })),
  };
}

/** the last test of a version, in short */
/** of an app drawn on the pages: what its own steps look at. The words of the reply workflow would not be true of it */
const ownChecks = (context: Context, version: string) => (context.config.latest && context.project.made ? { checks: checkedBy(getVersion(context.project.workflowDir, version)) } : {});
export function testOf(context: Context, version: string) {
  const run = latestEval(context, version);
  return run && { ...scoreOf(run), runAt: run.runAt, runBy: run.runBy, llmMode: run.llmMode, ...ownChecks(context, version) };
}

export function newVersion(context: Context, user: User, body: { basedOn?: unknown; changes?: unknown; why?: unknown }) {
  const changes = (body.changes ?? {}) as Partial<WorkflowConfig>;
  if (typeof changes.banned === 'string') changes.banned = (changes.banned as string).split(',').map((w) => w.trim()).filter(Boolean);
  if (changes.maxLength !== undefined) changes.maxLength = Number(changes.maxLength);
  if (changes.agents !== undefined) {
    const all = listVersions(context.project.workflowDir), asked = changes.agents && typeof changes.agents === 'object' ? changes.agents : {};
    for (const [id, n] of Object.entries(asked)) { const why = whyNotPin(context.db, id, Number(n), context.project.company, all.some((v) => pinOf(v.config, id) === n)); if (why) throw new Refusal(why, 409); }
    const base = getVersion(context.project.workflowDir, String(body.basedOn ?? workingVersion(context.db, context.project.workflowDir)));
    changes.agents = Object.fromEntries(Object.entries({ ...base.config.agents, ...asked }).filter(([, n]) => n > 1)); // version 1 is what a version says nothing of
  }
  return draftVersion(context, user, {
    basedOn: String(body.basedOn ?? workingVersion(context.db, context.project.workflowDir)),
    changes,
    why: String(body.why ?? ''),
  });
}

/** every new draft version is made here, whichever page asked for it, so every one is in the company's log */
export function draftVersion(context: Context, user: User, input: { basedOn: string; changes: Partial<WorkflowConfig>; why: string }) {
  if (context.config.latest) reasonsFirst(context, input);
  const made = createVersion(context.project.workflowDir, context.project.brainDir, { ...input, by: user.displayName });
  record(context.db, user, 'version.draft', `${context.project.id}/${made.id}`, { project: context.project.name, from: made.basedOn, why: made.why });
  return made;
}

/** the latest app: a node a version switches on must say on the map why it is there, or the admin's Playground has nothing to teach. A way of a node ('S4/strict') has the node's reason */
function reasonsFirst({ project }: Context, input: { basedOn: string; changes: Partial<WorkflowConfig> }): void {
  const on = input.changes.steps ?? getVersion(project.workflowDir, input.basedOn).config.steps ?? {};
  const steps = (readMap(project) as PlanMap | null)?.steps ?? [], flow = readFlow(project).steps;
  const missing = Object.keys(on).filter((target) => on[target] === true).flatMap((target) => {
    const step = steps.find((s) => s.id === target.split('/')[0]);
    return step?.why?.trim() ? [] : [step?.name ?? flow.find((s) => s.mapStep === target || s.strictMapStep === target)?.name ?? target];
  });
  if (missing.length) throw new Refusal(`ยังเก็บเป็นรุ่นใหม่ไม่ได้ เพราะ node ${[...new Set(missing)].map((n) => `"${n}"`).join(' และ ')} ยังไม่มีเหตุผลในผัง เขียนก่อนว่าใส่ไว้เพราะอะไร`, 409);
}

/** the playground: runs a version on a message and shows the result. Nothing is saved, no job is made.
 * No draft has two reasons, and the answer says which: the version asks the customer back first (asking), or a step failed (stopped) */
export async function tryVersion(context: Context, user: User, body: { version?: unknown; message?: unknown; input?: unknown }) {
  if (context.project.made) return tryDraft(context, user, { input: body.input, version: body.version ?? workingVersion(context.db, context.project.workflowDir) });
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) throw new Refusal('ใส่ข้อความลูกค้าที่จะลองก่อน');
  mustBeOpen(context);
  const version = getVersion(context.project.workflowDir, String(body.version ?? workingVersion(context.db, context.project.workflowDir)));
  const masked = maskPersonalInfo(message).text;
  const { id } = context.project;
  const steps: StepOutcome[] = [];
  let result: Execution | null = null;
  let stopped: { step: string; why: string } | null = null;
  try {
    result = await withinLimits(context, user, { project: id, need: roundNeed(context, context.project, version) },
      () => executeSteps({ ...context, llm: counted(context, user.id, id, 'try') }, { message: masked, version, onDone: (s) => steps.push(s) }));
  } catch (error) {
    const last = steps.at(-1);
    if (!last?.failed) throw error; // it never started: a full limit
    stopped = { step: last.name, why: messageOf(error) };
  }
  return {
    version: version.id,
    message: masked,
    draft: result?.draft ?? '',
    passed: result?.passed ?? false,
    asking: result?.asking ?? [],
    risk: result?.risk ? { level: result.risk.level, why: result.risk.why, by: result.risk.by } : null, // as jobRead.ts says it of a job
    stopped,
    steps: steps.map((s) => {
      const price = s.ask ? priceForAnswer(context.db, s.ask) : null, tokensIn = s.ask?.tokensIn ?? 0, tokensOut = s.ask?.tokensOut ?? 0;
      return { name: s.name, kind: s.kind, ok: s.ok, failed: s.failed ?? false, detail: s.detail, input: s.input, output: s.output, ms: s.ms, tokensIn, tokensOut, llmMode: s.ask?.mode ?? null, model: s.ask?.model ?? null,
        priceInPerMTok: price?.input ?? null, priceOutPerMTok: price?.output ?? null, costUsd: s.heldUsd ?? costOf(price, tokensIn, tokensOut) };
    }),
  };
}

/** the test cases of a version, run now; the AI calls it makes count, and a limit with too few calls left stops it unless its checks are code only */
export async function runTests(context: Context, user: User, versionId: string) {
  mustBeOpen(context);
  const version = getVersion(context.project.workflowDir, versionId);
  const { id } = context.project;
  keepMarks(context, null);
  return withinLimits(context, user, { project: id, need: evalNeed(context, version), whole: true }, () => runEvals({ ...context, llm: counted(context, user.id, id, 'test') }, version.id, user.id));
}

export function testsDetail(context: Context, versionId: string | null) {
  const id = versionId ?? workingVersion(context.db, context.project.workflowDir);
  const version = getVersion(context.project.workflowDir, id), latest = latestEval(context, id);
  const holesFile = path.join(context.project.dir, 'evals', context.project.workflowId, 'holes-found.json');
  return {
    version: id,
    dataset: datasetOf(context.project, context.config.latest ? heldCount(context.db, context.project.id) : 0),
    cases: readCases(context.project),
    stories: readStories(context.project), // the admin's Playground: each names the case that says what should happen
    latest, score: latest && { ...scoreOf(latest), ...ownChecks(context, latest.version) },
    notCovered: notCovered(context.project, version),
    holesFound: existsSync(holesFile) ? JSON.parse(readFileSync(holesFile, 'utf8')) : null,
  };
}

/** only a version whose tests passed on exactly what it is now may be sent to the admin, and used for real jobs */
export function testedAndPassed(context: Context, version: string, cannot: string): void {
  if (version === getLive(context.db, context.project.workflowDir).version) throw new Refusal(`${version} ใช้จริงอยู่แล้ว`, 409);
  const test = latestEval(context, version);
  if (!test) throw new Refusal(`${version} ยังไม่เคยทดสอบ กดทดสอบก่อน`, 409);
  const lost = context.config.latest ? importantLost(context, version).filter((l) => test.fresh || l.verdict === 'wrong') : []; // an old test says nothing of a case that came after it
  if (lost.length) throw new Refusal(`${version} ${cannot} เพราะ${lostWords(lost, getLive(context.db, context.project.workflowDir).version)}`, 409);
  if (!test.fresh) throw new Refusal(`ผลทดสอบของ ${version} เก่าแล้ว เพราะรุ่น โน้ต เคส หรือโค้ดตรวจเปลี่ยน ทดสอบใหม่ก่อน`, 409);
  if (!test.passed) throw new Refusal(`${version} ทดสอบไม่ผ่าน ${cannot}${context.config.latest ? failedWords(test.results) : ''}`, 409);
}
/** the case that stops it, by its name: an important one first. The version in use may never have been tested, so this says only what the new one did */
function failedWords(results: { name: string; right: boolean; why: string; important?: true }[]): string {
  const failed = results.filter((r) => !r.right).sort((a, b) => Number(b.important ?? false) - Number(a.important ?? false)), first = failed[0];
  return first ? ` เพราะ${first.important ? 'เคสสำคัญ' : 'เคส'} "${first.name}" ไม่ถูก${first.why ? `: ${first.why}` : ''}${failed.length > 1 ? ` และอีก ${failed.length - 1} เคส` : ''}` : '';
}

/** in what part somebody did it, for the log: the owner of the project with the reason they wrote (deliver.ts), the second reader, or the admin in an
 * emergency. In the latest app the risk and the evidence it stood on go with it (releasePolicy.ts releaseFacts) */
export type Own = ({ as: 'owner'; why: string } | { as: 'admin'; emergency: true; why: string }) & Record<string, unknown>;

/** reached from a builder's request that an admin accepted (reviews.ts), or from the owner of the project in the latest app (deliver.ts) */
export function setLive(context: Context, user: User, versionId: string, reviewId: number | null, own?: Own) {
  mustBeOpen(context);
  const { workflowDir } = context.project;
  const version = getVersion(workflowDir, versionId);
  testedAndPassed(context, version.id, 'ตั้งใช้จริงไม่ได้');
  for (const id of agentsAsked(version, flowOf(context.project, version))) { const { none } = inJob(context, version.config, id); if (none) throw new Refusal(`ตั้งใช้จริงไม่ได้ ${none}`, 409); }
  evidenceEnough(context, version.id);
  const live = getLive(context.db, workflowDir), trial = onTrial(context, version.id);
  writeLive(context.db, workflowDir, { version: version.id, setBy: user.displayName, setAt: nowIso(), previous: live.version || null, trial }, reviewId);
  record(context.db, user, 'version.live', `${context.project.id}/${version.id}`, { project: context.project.name, from: live.version, to: version.id, ...(trial ? { trial } : {}), ...own });
  return getLive(context.db, workflowDir);
}

/** back to the version that was live before; it was trusted then, so no new test is asked for */
export function rollback(context: Context, user: User, own?: Own) {
  mustBeOpen(context);
  const { workflowDir } = context.project;
  const live = getLive(context.db, workflowDir);
  if (!live.previous) throw new Refusal('ไม่มีรุ่นก่อนหน้าให้ย้อนกลับ', 409);
  getVersion(workflowDir, live.previous);
  writeLive(context.db, workflowDir, { version: live.previous, setBy: user.displayName, setAt: nowIso(), previous: live.version, trial: onTrial(context, live.previous) });
  record(context.db, user, 'version.rollback', `${context.project.id}/${live.previous}`, { project: context.project.name, from: live.version, to: live.previous, ...own });
  return getLive(context.db, workflowDir);
}

/**
 * The latest app, on recorded answers: a reply nobody recorded the AI check of can never be judged. It would fail every version (or, expected to
 * be refused, look right without anyone having read it), and no case can be taken out again. So it is refused before it is kept, unless code alone refuses it.
 */
async function canBeAnswered(context: Context, c: { message: string; reply: string; expect: string }): Promise<void> {
  if (!context.config.latest) return;
  const { config, notes } = getVersion(context.project.workflowDir, workingVersion(context.db, context.project.workflowDir)), ai = aiFor(config, 'judge');
  if (!config.aiCheck || (ai.route ?? context.llm.route).way !== 'recorded') return;
  if (c.expect === 'reject' && !(checkBanned(c.reply, config.banned).ok && checkLength(c.reply, config.maxLength).ok)) return;
  const { ask } = await judgeReply(context.llm, { message: c.message, reply: c.reply, rule: config.aiRule, notes, ...ai, agent: agentAt(context.db, 'judge', pinOf(config, 'judge')) });
  if (!ask) throw new Refusal('เก็บเป็นเคสไม่ได้ แอปนี้ใช้คำตอบของ AI ที่อัดไว้ และยังไม่มีคำตอบของตัวตรวจสำหรับข้อความนี้ ถ้าเก็บไว้ทุกรุ่นจะสอบไม่ผ่าน ใช้คำตอบที่ไม่ได้แก้คำ หรือรอทดสอบกับ AI จริง', 409);
}

/**
 * From the playground: keep one result as a test case a person judged, good (pass) or bad (reject).
 * The cases change, so every version's old test result stops counting until it is tested again.
 */
export async function addCase(context: Context, user: User, body: { message?: unknown; reply?: unknown; expect?: unknown; name?: unknown; important?: unknown; job?: unknown }) {
  if (context.project.made) return addMadeCase(context, user, body);
  const message = maskPersonalInfo(String(body.message ?? '')).text.trim();
  const reply = maskPersonalInfo(String(body.reply ?? '')).text.trim();
  if (!message || !reply) throw new Refusal('ต้องมีทั้งข้อความลูกค้าและคำตอบ');
  if (body.expect !== 'pass' && body.expect !== 'reject') throw new Refusal('เลือก เคสดี หรือ เคสเสีย');
  const cases = readCases(context.project);
  if (cases.some((c) => c.message === message && c.reply === reply)) throw new Refusal('มีเคสนี้อยู่แล้ว', 409);
  await canBeAnswered(context, { message, reply, expect: body.expect });
  const id = `p${cases.filter((c) => c.id.startsWith('p')).length + 1}`;
  const name = String(body.name ?? '').trim().slice(0, 80) || `${body.expect === 'pass' ? 'เคสดี' : 'เคสเสีย'} จากหน้าทดลอง โดย ${user.displayName}`;
  const added = { id, name, expect: body.expect, message, reply, ...(context.config.latest && body.important === true ? { important: true } : {}) };
  writeFileSync(context.project.casesFile, JSON.stringify([...cases, added], null, 2) + '\n');
  record(context.db, user, 'workflow.case', `${context.project.id}/${id}`, { project: context.project.name, name, expect: body.expect }); keepMarks(context, user);
  return { added, total: cases.length + 1 };
}

/** the same for a project made on the pages: its cases are draft/cases.json, where its owner reads and changes them. A judged reply becomes a case about that reply: the checks must let a good one through and catch a bad one */
/** expect 'answer': the same is asked again, and the new answer must have these words (must) and none of those (not) */
function addMadeCase(context: Context, user: User, body: { message?: unknown; reply?: unknown; expect?: unknown; name?: unknown; important?: unknown; job?: unknown; must?: unknown; not?: unknown }) {
  const { project } = context, again = body.expect === 'answer', given = maskPersonalInfo(String(body.message ?? '')).text.trim(), reply = again ? '' : maskPersonalInfo(String(body.reply ?? '')).text.trim(), must = again ? String(body.must ?? '').trim().slice(0, 300) : '', not = again ? String(body.not ?? '').split(/[,\n]/).map((w) => w.trim()).filter(Boolean).slice(0, 20) : [];
  if (again && !must) throw new Refusal('บอกคำที่ต้องอยู่ในคำตอบก่อน');
  if (!given || (!reply && !again)) throw new Refusal('ต้องมีทั้งสิ่งที่ส่งมาและคำตอบ');
  if (!again && body.expect !== 'pass' && body.expect !== 'reject') throw new Refusal('เลือก เคสดี หรือ เคสเสีย');
  const file = existsSync(project.casesFile) ? JSON.parse(readFileSync(project.casesFile, 'utf8')) as { cases?: Record<string, unknown>[] } : {}, cases = Array.isArray(file.cases) ? file.cases : [];
  if (cases.some((c) => c.given === given && (again ? !c.reply && c.expect === must : c.reply === reply))) throw new Refusal('มีเคสนี้อยู่แล้ว', 409);
  const id = `C-${1 + Math.max(0, ...cases.map((c) => Number(String(c.id).slice(2)) || 0))}`, name = String(body.name ?? '').trim().slice(0, 80) || `${again ? must : body.expect === 'pass' ? 'คำตอบที่ใช้ได้' : 'คำตอบที่ต้องจับได้'} จากงานจริง`;
  // from a job: what was filled in, field by field, or a form of two fields would leave the case half empty
  const from = typeof body.job === 'string' ? context.db.prepare('SELECT input_json FROM jobs WHERE id = ? AND project = ? AND trial = 0').get(body.job, project.id) as { input_json: string | null } | undefined : undefined, input = from?.input_json ? JSON.parse(from.input_json) as Record<string, string> : null;
  const added = { id, name, given, ...(input ? { input } : {}), ...(again ? { expect: must, ...(not.length ? { not } : {}), ...(from ? { from: body.job } : {}) } : { reply, expect: '', want: body.expect }), ...(body.important === true ? { important: true } : {}), at: nowIso(), off: null };
  mkdirSync(path.dirname(project.casesFile), { recursive: true });
  writeFileSync(`${project.casesFile}.tmp`, JSON.stringify({ formatVersion: 1, ...file, cases: [...cases, added] }, null, 2) + '\n');
  renameSync(`${project.casesFile}.tmp`, project.casesFile);
  record(context.db, user, 'workflow.case', `${project.id}/${id}`, { project: project.name, name, expect: body.expect }); keepMarks(context, user);
  return { added: { ...added, message: given, expect: body.expect }, total: cases.length + 1 };
}

/** สำคัญ: put on or taken off a case. It does not change what the case asks, so a test of before still counts; who builds decides, says why when it is taken off, and the record of the important cases keeps it (important.ts) */
export function markImportant(context: Context, user: User, body: { id?: unknown; on?: unknown; why?: unknown }) {
  const { project } = context, on = body.on === true, raw = existsSync(project.casesFile) ? JSON.parse(readFileSync(project.casesFile, 'utf8')) as Record<string, unknown>[] | { cases?: Record<string, unknown>[] } : [];
  const cases = Array.isArray(raw) ? raw : raw.cases ?? [], one = cases.find((c) => c.id === body.id);
  if (!one) throw new Refusal('ไม่พบเคสนี้ อาจถูกเลิกใช้ไปแล้ว', 404);
  const why = String(body.why ?? '').trim().slice(0, 300);
  if (!on && one.important === true && !why) throw new Refusal('บอกเหตุผลก่อนว่าทำไมไม่สำคัญแล้ว คนที่สองจะอ่านก่อนเปิดใช้รุ่นใหม่');
  keepMarks(context, null); // what was changed outside before this is not this person's doing
  const next = cases.map((c) => { if (c !== one) return c; const { important: _, ...rest } = c; return on ? { ...rest, important: true } : rest; });
  writeFileSync(`${project.casesFile}.tmp`, JSON.stringify(Array.isArray(raw) ? next : { ...raw, cases: next }, null, 2) + '\n');
  renameSync(`${project.casesFile}.tmp`, project.casesFile);
  keepMarks(context, user, { [String(one.id)]: why });
  return { id: one.id, important: on };
}
