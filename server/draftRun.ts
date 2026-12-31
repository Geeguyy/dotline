// The draft of a project made on the pages, before it is a version: what it still lacks, one try on what somebody types, all its cases. And the form of the app, once a version is in use.
// Nothing of a try is kept but the count of its AI calls; a test is kept, and counts for the version that is made from exactly this draft (publish.ts).
import { mustRunWhole } from './studio/canvas.ts';
import { mustBeOpen } from './access.ts';
import type { User } from './auth.ts';
import type { Context } from './context.ts';
import { departmentName, departmentsOf, peopleOf } from './departments.ts';
import { evalNeed, latestEval, runEvals, scoreOf } from './evals.ts';
import path from 'node:path';
import { fill } from './forms.ts';
import { entriesOf } from './local/allow.ts';
import { scriptsOf as standOf } from './local/ready.ts';
import { changedBy, draftOf, nameWho, versionOf } from './publish.ts';
import { withinLimits } from './quota.ts';
import { priceForAnswer, costOf } from './settings.ts';
import { Stopped } from './steps/made.ts';
import { HIDES } from './steps/hide.ts';
import { nameOfUpload, uploadPath } from './uploads.ts';
import { toolsPage } from './toolPage.ts';
import { registeredOf } from './architect/madeHere.ts';
import { TEMPLATES } from './steps/drawn.ts';
import { counted } from './usage.ts';
import { getLive, listVersions } from './versions.ts';
import { executeSteps, roundNeed, type Execution, type StepOutcome } from './workflow.ts';

export function draftPage(context: Context, user: User) {
  const { project, db } = context, others = db.prepare("SELECT username, display_name AS name FROM users WHERE company_id = ? AND active = 1 AND id NOT IN (SELECT user_id FROM project_members WHERE project_id = ?) AND role <> 'admin' ORDER BY display_name").all(project.company, project.id);
  const mcp = mcpDoors(context);
  if (project.hasWorkflow && !project.made) return { made: false, others, mcp };
  /** the last test of exactly this draft. Once it was kept, that test belongs to its version (publish.ts), and an older one of the draft before must not stand in its place */
  const testOfDraft = () => { const own = latestEval(context, 'draft'), kept = last?.print === version.print ? latestEval(context, last!.id) : null; return own?.fresh ? own : kept?.fresh ? kept : own ?? kept; };
  const { version, lacks, pieces } = draftOf(context), versions = project.made ? listVersions(project.workflowDir) : [], last = versions.at(-1), test = lacks.length ? null : testOfDraft();
  return {
    made: true, mcp, mark: version.flow!.mark ?? null, lacks, print: version.print, pieces: pieces.length, steps: version.flow!.steps.length, notes: Object.keys(version.notes), way: context.llm.made.way,
    test: test && { ...scoreOf(test), runAt: test.runAt, results: test.results }, versions: versions.length, changed: changedBy(context, user, last?.createdAt), last: last ? { id: last.id, why: last.why, same: last.print === version.print } : null, live: project.made ? getLive(db, project.workflowDir) : null,
    // what a step may be given to: people of the project, departments of the company
    people: db.prepare("SELECT users.username, users.display_name AS name, project_members.role FROM project_members JOIN users ON users.id = project_members.user_id WHERE project_members.project_id = ? AND users.active = 1 ORDER BY users.display_name").all(project.id),
    others,
    departments: departmentsOf(context, project.company).map((d) => ({ ...d, people: peopleOf(context, project.company, d.id) })), hides: HIDES,
    // M4: what a step may use, and what the page may draw
    tools: toolsPage(context).tools.filter((t) => t.sort !== 'script').map(({ id, sort, name, what, in: takes, stops }) => ({ id, sort, name, what, in: takes, stops })), templates: TEMPLATES,
    // the registered versions of the company's made tools, each by itself: a step names one (architect/madeHere.ts); no latest
    made: registeredOf(context).map((t) => ({ ref: `made:${t.id}@${t.version}`, id: t.id, version: t.version, name: t.name, purpose: t.purpose, in: t.inputs, out: t.outputs })),
    scripts: { ...scriptsOf(project), folder: `${path.basename(path.dirname(project.dir))}/${path.basename(project.dir)}/local` }, // of local/steps.json: what a step of this machine may run
    // the version in use, else the draft: may its scripts run here (null: it has none)
    waits: standing(context, project, getLive(db, project.workflowDir).version || null), runsScripts: version.flow!.steps.some((s) => s.kind === 'local-script'),
  };
}

/** who may use this app from their own AI: departments by name, and people let in one by one, counted. Set by the admin (capability/grants.ts) */
const mcpDoors = (context: Context) => { const { db, project } = context, rows = db.prepare("SELECT dept, user_id AS person FROM app_grants WHERE project = ? AND door = 'mcp'").all(project.id) as { dept: string | null; person: number | null }[]; return { departments: rows.flatMap((r) => (r.dept ? [departmentName(context, project.company, r.dept)] : [])), people: rows.filter((r) => r.person !== null).length }; };
const standing = (context: Context, project: Context['project'], version: string | null): string[] => (project.made && version ? standOf(context, project, version)?.waits ?? [] : []);
const scriptsOf = (project: Context['project']) => { const { entries, wrong } = entriesOf(project); return { wrong, list: entries.map((e) => ({ id: e.id, name: e.entry?.name ?? e.id, about: e.entry?.about ?? '', wrong: e.wrong, takes: Object.keys(e.entry?.in ?? {}) })) }; };
const stepView = (context: Context, s: StepOutcome) => {
  const price = s.ask ? priceForAnswer(context.db, s.ask) : null, tokensIn = s.ask?.tokensIn ?? 0, tokensOut = s.ask?.tokensOut ?? 0;
  return { step: s.step, name: s.name, kind: s.kind, ok: s.ok, path: s.path ?? null, failed: s.failed ?? false, detail: s.detail, input: s.input, output: s.output, ms: s.ms, tokensIn, tokensOut, llmMode: s.ask?.mode ?? null, model: s.ask?.model ?? null, costUsd: s.heldUsd ?? costOf(price, tokensIn, tokensOut), ...(Array.isArray(s.ask?.answer.looked) ? { looked: s.ask.answer.looked } : {}) };
};

/** one try on what was typed into the form; nobody is waited for, and whom a step would have waited for is said */
export async function tryDraft(context: Context, user: User, body: { input?: unknown; version?: unknown }) {
  mustBeOpen(context); if (String(body.version ?? 'draft') === 'draft') mustRunWhole(context);
  // a file this person sent for the try: its name goes into the words, and a made tool of the workflow reads the file itself (made/step.ts)
  const files: Record<string, string> = {}, named = (field: string, given: string) => { const name = nameOfUpload(context.db, { project: context.project.id, user: user.id, field }, given); if (name) files[field] = uploadPath(context.config, given); return name; };
  const version = versionOf(context, String(body.version ?? 'draft')), { input, message } = fill(version.form!, body.input, named), steps: StepOutcome[] = [], { id } = context.project;
  let result: Execution | null = null, stopped: string | null = null;
  try {
    result = await withinLimits(context, user, { project: id, need: roundNeed(context, context.project, version) }, () => executeSteps({ ...context, llm: counted(context, user.id, id, 'try') }, { message, input, version, passWaits: true, files, onDone: (s) => steps.push(s) }));
  } catch (error) { if (!(error instanceof Stopped)) throw error; stopped = error.message; }
  return { version: version.id, message, draft: result?.draft ?? '', passed: result?.passed ?? false, asking: result?.asking ?? [], marks: result?.state.marks ?? [], to: result?.to ? nameWho(context, result.to) : null, stopped, steps: steps.map((s) => stepView(context, s)),
    // the files made tools gave in this try, each with the address that plays or saves it (routes/m4-work.ts made-try); they go away after a day
    files: (result?.state.files ?? []).map((f) => ({ step: f.step, output: f.output, name: f.name, kind: f.kind, href: `/api/take/made-try/${encodeURIComponent(id)}/${encodeURIComponent(path.basename(path.dirname(f.path)))}?file=${encodeURIComponent(path.basename(f.path))}` })) };
}

export async function testDraft(context: Context, user: User, onNode?: (caseId: string, s: StepOutcome) => void) {
  mustBeOpen(context); mustRunWhole(context);
  const version = versionOf(context, 'draft'), { id } = context.project;
  const run = await withinLimits(context, user, { project: id, need: evalNeed(context, version), whole: true }, () => runEvals({ ...context, llm: counted(context, user.id, id, 'test') }, 'draft', user.id, onNode));
  return { ...scoreOf(run), runAt: run.runAt, results: run.results };
}
