// What Engineering shows and presses, from what this server keeps: the draft files of a project, its talk (draft/talk.json) and the runs of the Architect. There is no second store and no second Architect:
// a proposal is asked by architect/studio.ts and answered by the agent of the active set through the owner's sign-in (ai/operator.ts), or refused with the reason. Nothing here falls back to a stand-in.
import { archivedOf, archivedProjects, ownerIdOf, visibleProjects } from '../access.ts';
import { standMoves } from '../quality/stand.ts';
import { movesOf } from './archive.ts';
import { keep, keptOf, noted, openRun, runNow } from '../appAgents/trace.ts';
import { choiceOf } from '../ai/choice.ts';
import { answering, asSteps, mustBeOperator, resolveAll } from '../ai/operator.ts';
import { NAMES, refuse } from '../ai/connection.ts';
import type { Brand } from '../ai/types.ts';
import { layOps, reqsOf, type Draft } from '../architect/change.ts';
import { toolsHere, wantedOf, wantedTool } from '../architect/draft.ts';
import { changeDraft, decided, discardChange, draftWorkflow, printOf, undoChange, writeDraft, writeTalk, written } from '../architect/studio.ts';
import type { User } from '../auth.ts';
import { companyName } from '../front.ts';
import type { AppContext, Context } from '../context.ts';
import { readFile } from '../projectParts.ts';
import { saveFile } from '../projectStore.ts';
import type { Role } from '../permissions.ts';
import type { Project } from '../project.ts';
import { newId, nowIso, Refusal } from '../util.ts';
import { askAbout, askedIn, keepAnswer, talkSoFar } from './ask.ts';
import { factsOf } from './facts.ts';
import { begin, clearLater, gone, leave, sweep, wasLeft } from './setup.ts';
import { readIntent } from '../../studio/context/intent.js';
import { ranAs, standingOf } from './standing.ts';
import { fillIn } from './fill.ts';
import { sentOut, tellNone, telling } from './report.ts';
import { holdOf, TALK } from './meant.ts';
import { listNotes, noteBody } from '../brain.ts';
import { saveNote } from '../quality/notes.ts';
import { saveSkill, skillsPage, thingsIn } from '../quality/library.ts';
import { sourceId } from '../quality/notes.ts';
import { offeredNow } from './remember.ts';
import { brokenIn, EMPTY, goalOf, isFirst, isOpen, isProposal, leftOf, sidesOf, staleWhy, toolRows, unanswered, type Sides } from './proposal.ts';
import { approving, wordRows } from './words.ts';
import { CANVAS_FILE, cleanCanvas } from './canvas.ts';
import { getLive } from '../versions.ts';
import { applyPack, editsOf, keepBack, takeBack, ownersOf, titleOf, wordsSeen } from './save.ts';
import { lacksOf, saidAfter } from './lacks.ts';
import { goesBeyond, readCard, type Card } from './answers.ts';
import { langIn, settledWords } from './say.ts';
import { ranOf, useOf } from './numbers.ts';
import { seenAs } from '../clientName.ts';
import { spentIn, spentOf } from './spent.ts';
import { withSilent } from '../capability/fixes.ts';
import { sessionsSeen } from './sessions.ts';
import { roundsSeen, startTest } from './tests.ts';
import { awayOf, talkSeen } from './talk.ts';
import { draftOf, printOf as hashOf } from '../publish.ts';
import { versionsSeen } from './versions.ts';

type Item = Record<string, any>;
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), str = (x: unknown, most: number): string => (typeof x === 'string' ? x.trim().slice(0, most) : '');
const shut = (code: string, words: string, status = 409, more = {}) => new Refusal(words, status, { code, ...more });
export const SAID = {
  gone: 'This project has no such proposal.',
  lost: 'This order is not waiting to be tried again any more. The thread shows what became of it.',
  closed: 'This proposal was decided already.',
  stale: 'The draft changed after this proposal was made, so nothing was changed. Propose again to work from the draft as it is now.',
  invalid: 'This proposal leaves steps or inputs that do not hold together, so it cannot be applied. Nothing was changed.',
  drawn: 'The draft changed since this page read it, so the canvas was not saved. Look at the draft as it is now first.',
  undo: 'Only the last applied proposal can be taken back, once, and only while the draft is as it left it.',
  words: 'Write what the workflow should do, or what to change, first.',
  question: 'Write your question first.',
  notLive: 'No real answer came back, so nothing was kept.',
  cut: 'dotline was stopped while the agent was filling in the rest.',
  mute: 'The agent could not do this and gave no reason. Nothing was changed. Say it in other words, or ask why.',
  wait: 'The Architect is working on this project already. Wait for its answer.',
};

// ---------- a proposal, whichever way it was asked ----------
// the first draft of an empty project is kept whole with its run; a change is kept as its operations and the draft it was asked about. Both sides of it, and what the fill put in: proposal.ts
/** the talk of a project as the pages read it: words, and proposals with the draft before and after */
function threadOf(context: Context, user: User, talk: Item, now: ReturnType<typeof written>): Item[] {
  const print = now.print;
  return list(talk.thread).flatMap((x: Item, i): Item[] => {
    const id = `m${i + 1}`;
    if (x.who === 'me') return x.text || list(x.files).length ? [{ id, type: 'words', who: 'person', by: x.by ?? null, at: x.at ?? null, text: String(x.text), files: list(x.files) }] : [];
    if (isProposal(x)) {
      const s = sidesOf(context, x, now), state = x.kind === 'draft' ? x.state ?? 'open' : x.kind === 'built' ? 'applied' : x.state === 'done' ? 'closed' : x.state;
      if (s) return [{ id, type: 'proposal', run: x.runId, at: x.at, state, text: String(x.summary ?? x.say ?? ''), title: x.name ?? null, base: x.print, ...staleOf(context, x, now, state === 'open'), wrong: s.wrong, before: s.before, after: s.after, ...(s.kept.canvas ? { canvas: s.canvas } : {}), fill: s.fill ? filledOf(context, user, s, now, state === 'open') : null, calls: callsOf(context, x.runId).length, ticks: s.rows.filter((r) => r.guard && !r.refused).map((r) => ({ n: r.n, op: r.op, words: r.words })), refused: s.rows.filter((r) => r.refused).map((r) => ({ op: r.op, words: r.words })), left: list(x.left), wanted: list(x.wanted).map((w) => ({ name: w.name, purpose: w.purpose })), by: x.by ?? null, via: x.via ?? null, ...(x.auto ? { auto: true, named: list(x.named) } : {}), decidedAt: x.decidedAt ?? null, revision: x.revision ?? (talk.undo?.run === x.runId ? talk.undo?.print : null) ?? null, mode: x.mode, model: x.model, canUndo: state === 'applied' && talk.undo?.run === x.runId && talk.undo?.print === print }];
    }
    if (x.kind === 'failed') return [{ id, type: 'failed', who: 'agent', at: x.at ?? null, text: String(x.text ?? ''), run: x.runId ?? null, again: x.id }];
    const said = [x.text, x.summary, x.say, ...list(x.questions), ...list(x.cannot).map((c) => [c.what, c.why, c.instead].filter(Boolean).join(' · '))].filter(Boolean).join('\n') || (['change', 'cannot'].includes(x.kind) ? SAID.mute : ''); // an answer without a word is said too, not left out
    return said ? [{ id, type: 'words', who: 'agent', at: x.at ?? null, text: said, run: x.runId ?? null, asks: list(x.questions).length > 0, mode: x.mode ?? null, model: x.model ?? null, ...(x.test ? { test: x.test } : {}) }] : [];
  });
}

const staleOf = (context: Context, x: Item, now: ReturnType<typeof written>, open: boolean) => { const why = open ? staleWhy(context, x, now) : null; return { stale: why !== null, ...(why ? { staleWhy: why } : {}) }; };
/** the calls of a run, each with its own tokens */
const callsOf = (context: Context, run: string) => context.db.prepare("SELECT name, state, tokens_in AS tokensIn, tokens_out AS tokensOut FROM agent_run_steps WHERE run_id = ? AND kind = 'agent' AND state <> 'refused' ORDER BY seq").all(run) as { name: string; state: string; tokensIn: number; tokensOut: number }[];
/** what the fill put into a proposal, and what it leaves. One that nobody works on any more and never ended was cut off with the app */
function filledOf(context: Context, user: User, s: Sides, now: ReturnType<typeof written>, open: boolean) {
  const f = s.fill!, cut = f.state === 'going' && !busy.has(context.project.id), left = f.state === 'going' && !cut ? [] : open ? leftOf(context, user, s, now) : f.left ?? []; // while the agent still mends, no half of the list is given out
  return { state: cut ? 'stopped' : f.state, why: cut ? SAID.cut : f.why, goal: f.goal ? { was: f.base.goal, now: f.goal } : null, words: f.words, left, approve: left.filter((r) => r.kind === 'noApprover').map((r) => r.step),
    // of those, the ones the request itself gives to whoever wrote it: ticked on the page, seen before Apply, and taken on only with that press
    mine: left.filter((r) => r.kind === 'noApprover' && s.after.steps.find((x) => x.id === r.step)?.approver === 'requester').map((r) => r.step) };
}

/** who answered a message, as its run was written down: never what was sent */
function sourceOf(context: Context, run: string) {
  const r = context.db.prepare('SELECT agent, version, set_version AS "set", provider, model, effort, evidence FROM agent_runs WHERE id = ?').get(run) as { agent: string; version: number; set: number | null; provider: Brand | null; model: string | null; effort: string | null; evidence: string } | undefined;
  return r ? { ...r, ...ranAs(context.db, r), calls: callsOf(context, run), spent: spentIn(context.db, run), provider: r.provider ? NAMES[r.provider] : !r.model ? null : r.model.startsWith('claude') ? 'Claude Code' : 'Codex' } : null; // a run from before the provider was kept: only Claude's models are named so
}
/** the two halves of the one thread, by time. An item without a time stays behind the one before it */
function joined(talk: Item[], asks: Item[]): Item[] {
  const out: Item[] = []; let i = 0;
  for (const x of talk) { while (i < asks.length && x.at && asks[i].at < x.at) out.push(asks[i++]); out.push(x); }
  return [...out, ...asks.slice(i)];
}

// ---------- reading ----------
/** everything the pages stand on, of the company of this person and only the projects they are in. Nothing made up: what the server does not keep is not named */
export function world(context: AppContext, user: User) {
  const nameOf = (id: number | null) => (id === null ? null : (context.db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? null);
  const all = context.projects(), projects = [...visibleProjects(context.db, user, all).filter((p) => p.role !== 'user' && !wasLeft({ project: p })), ...archivedProjects(context.db, user, all)].map((p) => projectOf(context, user, p, nameOf));
  return { at: nowIso(), me: { id: user.id, name: user.displayName, operator: user.operator === true }, company: { id: user.companyId, name: companyName(context.db, user.companyId as string) }, pretend: context.config.pretendAi, agents: { architect: standingOf(context.db, 'architect') }, projects };
}
/** a draft that cannot be read closes no list of versions */
const versionsHere = (context: Context) => { try { return versionsSeen(context); } catch { return { list: [], now: null, from: null }; } };
function projectOf(app: AppContext, user: User, project: Project & { role: Role }, nameOf: (id: number | null) => string | null) {
  const context = { ...app, project } as Context, owner = ownerIdOf(app.db, project.id), words = wordsSeen(context), base = { words, ran: ranOf(app.db, project.id), tests: roundsSeen(context), versions: versionsHere(context), mark: markOf(context), sessions: sessionsSeen(context), spent: spentOf(context), use: useOf(app.db, project.id), archived: archivedOf(app.db, project.id), moves: [...movesOf(app, project.id), ...standMoves(app, project.id)], edits: editsOf(app, project.id, user.id), owners: owner === user.id ? ownersOf(app, project.company) : null, // whom the owner may give it to
    id: project.id, name: project.name, about: project.about ?? '', goal: project.goal, kind: project.kind, role: project.role, owner, ownerName: nameOf(owner), createdAt: (app.db.prepare('SELECT created_at AS at FROM projects WHERE id = ?').get(project.id) as { at: string } | undefined)?.at ?? nowIso() };
  const live = project.hasWorkflow ? getLive(app.db, project.workflowDir) : null, version = live?.version ? { id: live.version, at: live.setAt, by: live.setBy, trial: live.trial === true } : null;
  try {
    const w = written(context), tools = [...toolsHere(context), ...wantedOf(w.talk.wanted).map(wantedTool)], lines = (talk: Item, asks?: number[]) => joined(threadOf(context, user, talk, w), askedIn(context, project.id, asks, (run, n) => offeredNow(context, user, run, n))).map((x) => (x.run ? { ...x, source: x.via ? null : sourceOf(context, x.run) } : x)), thread = lines(w.talk), gone = awayOf(app, project.id).map((a) => ({ id: a.id, at: a.at, by: a.by, name: a.name, thread: lines({ ...w.talk, ...a.held }, a.asks) })), flow = readFile(project, 'draft/flow.json');
    const found = w.draft.steps.length ? withSilent(layOps(w.draft, [], { tools, requirements: reqsOf(w.talk.requirements) }).blockers, w.draft, tools).map((b) => ({ step: b.step, field: b.field, code: b.code, words: b.words, person: b.for === 'person' })) : [];
    const row = { ...base, version, hasDraft: Boolean(flow), draft: w.draft, canvas: w.canvas, approvers: Object.fromEntries(Object.values(w.canvas.steps).filter((s) => s.who !== undefined).map((s) => [s.who, nameOf(s.who)])), tools: toolRows(context), print: w.print, seen: w.seen, thread, gone, failed: failedRuns(context), talk: talkSeen(context, w.talkRev), asking: list(w.talk.pending?.questions).length > 0, busy: busy.has(project.id), now: nowOn(project.id), setup: Boolean(w.talk.setup) && !w.draft.steps.length };
    const lacksWith = (of: typeof found) => lacksOf(context, user, row, of, { asked: w.talk.asked, tried: w.talk.tried, lang: langIn(w.talk), drafts: wordRows(context), said: w.talk }), lacks = lacksWith(found);
    // what stops the test and has no row yet is one too: a page never says that it can run while the test says that it cannot
    const more = w.draft.steps.length ? draftOf(context).lacks.filter((l) => !lacks.some((r) => (r.blocks || r.group === 'connect') && (!l.step || r.step === l.step))) : [];
    return { ...row, lacks: more.length ? lacksWith([...found, ...more.map((l) => ({ step: l.step ?? '', field: l.field ?? '', code: l.code ?? 'cannot-run', words: l.words, person: false }))]) : lacks };
  } catch (error) { // a file of this one project that cannot be read closes this one project, not the page
    return { ...base, version, hasDraft: false, draft: EMPTY, print: '', seen: '', lacks: [], thread: [], gone: [], talk: '', asking: false, busy: false, unread: error instanceof Refusal ? error.message : 'The draft of this project could not be read.' };
  }
}

// ---------- asking ----------
const busy = new Set<string>(), busySince = new Map<string, { at: string; text: string; by: string; again: string | null }>(); // the words that are on their way: in memory only, until the answer puts them in the thread
const nowOn = (id: string) => (busy.has(id) && busySince.get(id)) || null;
/** one press of Propose: the first draft of an empty project, or a change of the draft there is. The model is asked for its state first, so a closed way writes nothing at all */
/** the presses of this project that failed before anything was said: they stand in no thread, and Runs has them all the same */
const failedRuns = (context: Context) => (context.db.prepare("SELECT id, at FROM agent_runs WHERE project_id = ? AND place = 'studio' AND state = 'failed' ORDER BY at DESC, rowid DESC LIMIT 50").all(context.project.id) as { id: string; at: string }[]).map((r) => ({ ...r, source: sourceOf(context, r.id) }));
export async function proposeIn(context: Context, user: User, body: Item) {
  // Try again: the order as the thread has it, with the Skill that came with it
  const again = body.again === undefined ? null : String(body.again); if (body.again !== undefined) { const thread = list(written(context).talk.thread), i = thread.findIndex((x) => x.kind === 'failed' && x.id === body.again); if (i < 1 || Object.keys(body).some((k) => k !== 'again' && k !== 'words')) throw shut('gone', SAID.lost, 404); body = { words: thread[i - 1].text, ...(thread[i].skill ? { skill: thread[i].skill } : {}) }; }
  const words = str(body.words, 20_000);
  const create = body.create === true || Boolean(written(context).talk.setup); // a setup stays one until its draft stands, also on Try again
  if (create) { if (written(context).draft.steps.length) throw shut('not_setup', 'This project has a workflow already.'); await sweep(context, user, (id) => busy.has(id)); }
  return asking(context, user, body, ['words', 'step', 'skill', 'create'], Boolean(words || body.skill), async () => {
    if (create) begin(context, user);
    const made = sentOut(context);
    try {
      const r = await (written(context).draft.steps.length ? change(context, user, words, body) : first(context, user, words, body)); if (r.result === 'ask' || r.result === 'cannot') telling(context, r.run, () => tellNone(context, user, r.run, { stop: r.result === 'ask' ? 'questions' : 'cannot' })); return create && r.result === 'draft' ? { ...r, ...saveFirst(context, user, r.run) } : r;
    } catch (error) { const run = runNow(); if (run) telling(context, run, () => tellNone(context, user, run, { error, went: made === null || sentOut(context) !== made })); throw error; }
  }, (error) => keepLost(context, user, words, body, error), again);
}
/** the thread without the line of this same order that failed just before */
const tried = (thread: Item[], words: string): Item[] => (thread.at(-1)?.kind === 'failed' && thread.at(-2)?.text === words ? thread.slice(0, -2) : thread);
/** a first order that failed: its words and what happened stay in the thread, with what it needs to be tried again. Nothing is asked by itself */
function keepLost(context: Context, user: User, words: string, body: Item, error: unknown): void {
  if (wasLeft(context)) return; const now = written(context); if (now.draft.steps.length) return;
  const at = nowIso(), text = String((error as Error)?.message ?? error).slice(0, 500), thread = tried(list(now.talk.thread), words), files = list(body.skill?.files);
  writeTalk(context, user, now, { ...now.talk, ...(body.create === true && !now.talk.setup ? { setup: { at } } : {}), thread: [...thread, { at, who: 'me', text: words, by: user.displayName, ...(files.length ? { files: files.map((f) => String(f?.name ?? '')) } : {}), failed: true }, { at, who: 'agent', kind: 'failed', id: newId('F'), runId: runNow(), text, ...(body.skill ? { skill: body.skill } : {}) }] });
}
/** one press of Ask: words about the draft, or about one node of it. Nothing of the project is written (ask.ts) */
export async function askIn(context: Context, user: User, body: Item) {
  const words = str(body.words, 4000);
  return asking(context, user, body, ['words', 'about', 'of'], Boolean(words), () => answer(context, user, words, str(body.about, 80) || null, str(body.of, 80) || null));
}
const rowNow = (context: Context, user: User): Item => projectOf(context as unknown as AppContext, user, { ...context.project, role: 'builder' } as Project & { role: Role }, () => null) as Item;
const answer = (context: Context, user: User, words: string, about: string | null, of: string | null = null) => askAbout(context, user, words, about, () => shut('not_live', SAID.notLive, 502), `${factsOf(context, user, rowNow(context, user), about)}${pointed(context, user, of)}`);
/** the message of this thread the person pointed at, as the thread shows it */
function pointed(context: Context, user: User, of: string | null): string {
  if (!of) return ''; const [, kind, id] = /^(brain|skill):(.+)$/.exec(of) ?? [];
  if (kind) { const it = kind === 'brain' ? listNotes(context.project.brainDir).map((n) => ({ name: n.name, id: sourceId(n.name, n.text), text: noteBody(n.text) })).find((n) => n.id === id) : list((skillsPage(context) as Item).skills).map((s) => ({ name: s.name, id: s.id, text: list(s.versions).at(-1)?.text })).find((s) => s.id === id); if (!it) throw shut('note_gone', 'This note or Skill is not in the project any more.'); return `\n\nTHE ${kind === 'brain' ? 'NOTE' : 'SKILL'} THE PERSON POINTS AT “${it.name}”: ${String(it.text ?? '').slice(0, 4000)}`; }
  const x = list(rowNow(context, user).thread).find((i) => i.id === of.replace(/-said$/, '')); if (!x) throw shut('message_gone', 'This message is not in the thread any more.');
  return `\n\nTHE MESSAGE THE PERSON POINTS AT (${x.who === 'person' ? x.by ?? 'a person' : 'the Architect'}, ${x.at}): ${String(x.text).slice(0, 4000)}`;
}
/** the one door of the talk: words, and what they are about. What they want is read from them (studio/context/intent.js); where the words do not say it, one call answers or proposes. Ask and an answer write no file of the project; a proposal waits for Apply; a test begins only on plain words for it */
export async function talkIn(context: Context, user: User, body: Item) {
  const { intent, words } = readIntent(str(body.words, 20_000), body.intent), about = str(body.about, 80) || null, of = str(body.of, 80) || null, { draft } = written(context);
  if (intent === 'ask') return askIn(context, user, { words, ...(about ? { about } : {}), ...(of ? { of } : {}) });
  if (intent === 'test') {
    if (Object.keys(body).some((k) => !['words', 'about', 'intent'].includes(k))) throw refuse('choice_not_allowed', 400); if (busy.has(context.project.id)) throw shut('busy', SAID.wait);
    const { id } = await startTest({ ...context, llm: asSteps(context, user, context.project.id) }, user), now = written(context), at = nowIso();
    writeTalk(context, user, now, { ...now.talk, thread: [...list(now.talk.thread), { at, who: 'me', text: str(body.words, 4000), by: user.displayName }, { at, who: 'agent', kind: 'started', test: id, text: 'The test cases are running on this draft.' }] }); return { result: 'test', test: id };
  }
  if (!draft.steps.length) return proposeIn(context, user, { words });
  return asking(context, user, body, ['words', 'about', 'intent', 'of'], Boolean(words), async () => {
    try { const r = await change(context, user, words, { step: draft.steps.some((s) => s.id === about) ? about : undefined }, intent === 'auto', about, of); if (r.result === 'ask' || r.result === 'cannot') telling(context, r.run, () => tellNone(context, user, r.run, { stop: r.result === 'ask' ? 'questions' : 'cannot' })); return r; }
    catch (error) { const run = runNow(); if (run) telling(context, run, () => tellNone(context, user, run, { error, went: true })); throw error; }
  });
}
/** Leave without saving, of a workflow that is still being made */
export const leaveIn = (context: Context, user: User) => leave(context, user, busy.has(context.project.id));
/** what is being done for this project at this moment, from the lines the running work has written of itself: nothing here is guessed. key: the words of it are the page's */
/** a short mark of what can also come from outside this page (Engineering MCP): the draft and its thread, the saved versions, the rounds of tests. An open page that sees another one reads again */
function markOf(context: Context): string {
  const { db, project } = context, one = (sql: string) => Object.values(db.prepare(sql).get(project.id) as object).join('.'); let now = ''; try { const w = written(context); now = `${w.print}/${hashOf(w.talk)}`; } catch { /* a draft that cannot be read has no mark of its own */ }
  return hashOf([now, one('SELECT COUNT(*), MAX(n) FROM studio_versions WHERE project = ?'), one("SELECT COUNT(*), COUNT(ended_at), COUNT(*) FILTER (WHERE state = 'waiting'), COUNT(*) FILTER (WHERE state = 'held') FROM studio_tests WHERE project = ?")]);
}
export function doing(context: Context) {
  const mark = markOf(context), since = busySince.get(context.project.id)?.at; if (!busy.has(context.project.id) || !since) return { busy: false, events: [], mark };
  const run = context.db.prepare("SELECT id FROM agent_runs WHERE project_id = ? AND place = 'studio' AND at >= ? ORDER BY rowid DESC LIMIT 1").get(context.project.id, since) as { id: string } | undefined, rows = run ? context.db.prepare("SELECT kind, name, state, at FROM agent_run_steps WHERE run_id = ? AND kind IN ('agent', 'check') AND parent IS NULL ORDER BY seq").all(run.id) as { kind: string; name: string; state: string; at: string }[] : [];
  const key = (r: { kind: string; name: string }): string | null => (r.kind === 'agent' ? (r.name === 'ask' ? 'answer' : r.name === 'repair' ? 'repair' : /fill/.test(r.name) ? 'fill' : /change/.test(r.name) ? 'change' : 'draft') : /ตรวจ|อ่านแบบฟอร์ม/.test(r.name) ? 'check' : null);
  return { busy: true, since, mark, events: [{ key: 'read', state: 'done', at: since }, ...rows.flatMap((r) => { const k = key(r); return k ? [{ key: k, state: r.state === 'running' ? 'running' : 'done', at: r.at }] : []; })] };
}
/** the first draft of a creation is saved at once: pressing Create workflow was the word for it. The owner is named where the request says that they approve; that approves no run. One that does not hold together waits as a proposal, with its reason */
function saveFirst(context: Context, user: User, run: string): Item {
  const now = written(context), thread = list(now.talk.thread), item = thread.find((x) => x.runId === run && isProposal(x)), s = item && sidesOf(context, item, now); if (!item || !s) return {};
  const named = s.fill ? filledOf(context, user, s, now, true).mine : leftOf(context, user, s, now).filter((r) => r.kind === 'noApprover' && s.after.steps.find((x) => x.id === r.step)?.approver === 'requester').map((r) => r.step);
  try { settleNow(context, user, { what: 'apply', run, print: item.print, ticked: [], you: named }, { auto: true, named }); return { applied: true }; } catch (error) { if (!(error instanceof Refusal)) throw error; return { applied: false, why: error.message }; }
}
/** the first draft of a project as an AI outside wrote it (capability/engineer.ts): the same thread, the same record and the same save as one the Architect made. No AI is asked */
/** wait: it is not saved but waits for Apply, as a first draft of a project where something stood before */
export function createFrom(context: Context, user: User, x: { shape: Item; words: string; via: string; goal?: string; wait?: boolean }): Item {
  begin(context, user); const now = written(context), at = nowIso(), seen = printOf(EMPTY, now.canvas), d = x.shape, run = openRun(context.db, { place: 'studio', company: context.project.company, project: context.project.id, by: user.id, agent: 'architect', version: 0, team: null, set: null, evidence: 'recorded' }); run.finish('done');
  keep(context.db, run.id, { print: seen, canvas: now.canvas, outside: x.via, first: { steps: d.steps, fields: d.fields, cases: d.cases, outputs: list(d.outputs), requirements: d.requirements ?? null, wanted: list(d.wanted), notes: null, brief: x.words, ...(x.goal ? { goal: x.goal } : {}) } });
  writeTalk(context, user, now, { ...now.talk, thread: [...list(now.talk.thread), { at, who: 'me', text: x.words, by: user.displayName, via: x.via }, { at, who: 'agent', kind: 'draft', state: 'open', runId: run.id, mode: 'outside', model: null, via: x.via, print: seen, name: d.name, summary: d.summary || `Created from ${x.via}`, left: [], wanted: list(d.wanted), cannot: [] }] });
  return { run: run.id, ...(x.wait ? { applied: false } : saveFirst(context, user, run.id)) };
}
/** a project that was made for a workflow which could not be saved goes away again, as one that is left without saving */
export const takeAway = (context: Context, user: User): void => { void leave(context, user, false).catch(() => {}); };
async function asking<T>(context: Context, user: User, body: Item, may: string[], said: boolean, work: () => Promise<T>, lost: (error: unknown) => void = () => {}, again: string | null = null): Promise<T> {
  mustBeOperator(context, user);
  if (Object.keys(body).some((k) => !may.includes(k))) throw refuse('choice_not_allowed', 400);
  const id = context.project.id;
  if (!said) throw shut('no_words', may.includes('about') ? SAID.question : SAID.words, 400);
  const choice = choiceOf(context.db, id, user.id), at = (await resolveAll(context)).positions.find((p) => p.position === 'architect');
  if (!at) throw refuse('position_unknown', 404);
  const { code } = await answering(context, at, choice);
  // words that cannot be kept never hide why the press failed
  const failed = (error: unknown): unknown => { try { lost(error); } catch (e) { console.error(`the words of an order that failed could not be kept (${(e as Error)?.name ?? 'error'})`); } return error; };
  if (code && !busy.has(id)) throw failed(refuse(code)); if (code) throw refuse(code);
  if (busy.has(id)) throw shut('busy', SAID.wait);
  busy.add(id); busySince.set(id, { at: nowIso(), text: str(body.words, 20_000), by: user.displayName, again });
  try { return await noted(async () => { try { return await work(); } catch (error) { throw failed(error); } }); } finally { busy.delete(id); busySince.delete(id); if (wasLeft(context)) void clearLater(context, user); }
}
async function change(context: Context, user: User, words: string, body: Item, auto = false, about: string | null = null, of: string | null = null, card: Card | null = null) {
  const { draft: before, canvas } = written(context), step = str(body.step, 40) || undefined, at = nowIso(), r = await changeDraft(context, user, { words, step }, { auto, said: talkSoFar(context), facts: `${factsOf(context, user, rowNow(context, user), about ?? step ?? null)}${pointed(context, user, of)}\n\n${TALK}${card ? `\n\nTHE PERSON ANSWERED A CARD OF QUESTIONS, all at once. Lay every answer in one proposal, change only the steps the questions are about, and ask nothing that is answered here:\n${words}` : ''}`,
    broken: (c) => brokenIn(context, written(context), c).map((w) => `- ${[...before.steps, ...before.fields, ...(before.outputs ?? [])].find((x) => x.id === (w.step ?? w.field))?.name ?? w.step ?? w.field}: ${w.words}`).join('\n') || null, hold: (c, agreed) => holdOf(before, c, words, agreed) }), k = keptOf(context.db, r.runId)?.kept;
  keep(context.db, r.runId, { ...k, before, canvas, ...(card ? { answered: card.answered, byPerson: card.byPerson, settled: card.settled } : {}) }); // the draft it was asked about, so that the page can show both sides later too
  if (r.mode === 'stand-in') throw shut('not_live', SAID.notLive, 502);
  if (r.result === 'answer') { if (!r.say) throw new Refusal('The answer came back empty. Ask again.', 502, { code: 'empty_answer' }); keepAnswer(context, user, { run: r.runId, at, about, print: r.print, words, answer: r.say, mode: r.mode, model: r.model }); }
  if (card) { const now = written(context), thread = list(now.talk.thread), i = thread.findLastIndex((x) => x.who === 'me' && x.text === str(words, 2000)); if (i >= 0) writeTalk(context, user, now, { ...now.talk, thread: put(thread, i, { ...thread[i], text: card.words, card: card.typed }) }); }
  // the agent is asked once for the whole card; another round is only for what its answer itself came to lack
  const more = r.result === 'change' && (!card || !laidOnly(context, user, r.runId, card)); if (more) await fillIn(context, user, r.runId, words, '', card?.start);
  return { run: r.runId, result: r.result };
}
/** what code laid of a card, beside the answer of the agent. true: nothing came to lack that the agent was not asked for before */
function laidOnly(context: Context, user: User, run: string, card: Card): boolean {
  const now = written(context), item = list(now.talk.thread).find((x) => x.runId === run && x.who !== 'me'), had = new Set(list(rowNow(context, user).lacks).map((r) => r.id));
  keep(context.db, run, { ...keptOf(context.db, run)!.kept, fill: fillOf(context, card) }); const s = item && sidesOf(context, item, now);
  return !s || !leftOf(context, user, s, now).some((r) => r.group === 'agent' && !had.has(r.id));
}
const fillOf = (context: Context, card: Card): Item => ({ state: 'done', why: null, goal: card.start.goal, patch: card.start.patch, asked: {}, words: [], base: { goal: goalOf(context) } });
/** one press for every question of the card (answers.ts). done: all of it stands · waits: the agent changed more than the answers cover, so that waits for Apply · refused: the agent gave no change, and nothing was written */
export async function answersIn(context: Context, user: User, body: Item) {
  if (busy.has(context.project.id)) throw shut('busy', SAID.wait);
  const now = written(context), lang = langIn(now.talk), card = readCard(context, user, body, rowNow(context, user), lang), at = nowIso(), give = (state: 'done' | 'waits' | 'refused', run: string | null) => ({ state, run, lacks: rowNow(context, user).lacks });
  const yes = (): void => {
    for (const w of card.approve) { const words = { id: w.id, rev: w.rev }, had = w.kind === 'skill' && thingsIn(context.project, ['skill']).some((t) => t.id === w.id), seen = JSON.parse(w.seen) as unknown;
      approving(context, w.kind as 'note' | 'skill', { words }, () => (w.kind === 'note' ? saveNote(context, user, { name: w.name, text: w.content, seen, why: 'Approved with the questions', approve: true, words }) : saveSkill(context, user, { ...(had ? { id: w.id, seen, why: 'Approved with the questions' } : {}), name: w.name, text: w.content, approve: true, words }))); }
    for (const n of card.write) saveNote(context, user, { name: n.name, text: n.text, seen: null, why: 'Written with the questions', approve: true });
  };
  const apply = (run: string): 'done' | 'waits' => { const print = list(written(context).talk.thread).find((x) => x.runId === run && isProposal(x))?.print; try { settleNow(context, user, { what: 'apply', run, print, ticked: [] }); return 'done'; } catch (error) { if (!(error instanceof Refusal)) throw error; return 'waits'; } };
  if (card.rest) return asking(context, user, { words: card.rest }, ['words'], true, async () => {
    const { run, result } = await change(context, user, card.rest!, {}, false, null, null, card), after = written(context), item = list(after.talk.thread).find((x) => x.runId === run && isProposal(x));
    if (result !== 'change' || !item || !isOpen(item)) { telling(context, run, () => tellNone(context, user, run, { stop: result === 'ask' ? 'questions' : 'cannot' })); return give('refused', run); }
    const s = sidesOf(context, item, after), mine = sidesOf(context, item, after, { kept: { ...s?.kept, ops: [] }, fill: fillOf(context, card) as never }); yes();
    return give(s && mine && !s.wrong.length && !goesBeyond(s, mine, card.named) ? apply(run) : 'waits', run);
  });
  yes(); if (!card.start.goal && !Object.keys(card.start.patch).length && !card.answered.length) return give('done', null);
  const run = openRun(context.db, { place: 'studio', company: context.project.company, project: context.project.id, by: user.id, agent: 'architect', version: 0, team: null, set: null, evidence: 'recorded' }); run.finish('done');
  const requirements = reqsOf(now.talk.requirements), talk = written(context); keep(context.db, run.id, { print: now.print, before: now.draft, canvas: now.canvas, requirements, wanted: [], outside: 'app', ops: [], answered: card.answered, byPerson: card.byPerson, settled: card.settled, fill: fillOf(context, card) });
  writeTalk(context, user, talk, { ...talk.talk, thread: [...list(talk.talk.thread), { at, who: 'me', text: card.words, by: user.displayName, card: card.typed }, { at, who: 'agent', kind: 'change', runId: run.id, print: now.print, result: 'change', say: settledWords(lang), questions: [], cannot: [], wanted: [], rows: [], lacks: [], fromFailure: false, state: 'open', mode: 'outside', model: null }] });
  return give(apply(run.id), run.id);
}
async function first(context: Context, user: User, words: string, body: Item) {
  const was = written(context), p = was.talk.pending ?? null, answers = p?.questions?.length ? { ...p, said: [...list(p.said), { q: p.questions.join(' / '), a: words }], questions: [] } : null;
  const pending: Item = answers ?? { brief: words, said: [], questions: [], ...(body.skill ? { skill: body.skill } : {}) };
  const d = await draftWorkflow(context, user, { brief: pending.brief, said: pending.said, ...(pending.skill ? { skill: pending.skill } : {}) }) as Item;
  if (d.mode === 'stand-in') throw shut('not_live', SAID.notLive, 502);
  if (wasLeft(context)) throw gone();
  // the talk is read again: something may have been said while the model was thinking
  const now = written(context), at = nowIso(), me = { at, who: 'me', text: words, by: user.displayName, ...(body.skill ? { files: list(body.skill.files).map((f) => String(f?.name ?? '')) } : {}) };
  const made = { at, who: 'agent', runId: d.runId, mode: d.mode, model: d.model }, seen = printOf(EMPTY, was.canvas); // an empty draft with the canvas it was asked beside
  const item = d.result === 'draft' ? { ...made, kind: 'draft', state: 'open', print: seen, name: d.name, summary: d.summary, left: list(d.left), wanted: list(d.wanted), cannot: list(d.cannot) }
    : d.result === 'ask' ? { ...made, kind: 'ask', questions: list(d.questions) } : { ...made, kind: 'cannot', text: d.why ?? '', cannot: list(d.cannot) };
  if (d.result === 'draft') keep(context.db, d.runId, { print: seen, canvas: was.canvas, first: { steps: d.steps, fields: d.fields, cases: d.cases, outputs: list(d.outputs), requirements: d.requirements ?? null, wanted: list(d.wanted), notes: d.notes ?? null, decide: list(d.decide), brief: pending.brief } });
  writeTalk(context, user, now, { ...now.talk, pending: d.result === 'ask' ? { ...pending, questions: list(d.questions) } : null, thread: [...tried(list(now.talk.thread), words), me, item] });
  // the proposal stands in the thread before anything more is asked, so a fill that is cut off leaves it there
  if (d.result === 'draft') await fillIn(context, user, d.runId, [...list(pending.said).map((x) => String(x.a)), words].join('\n'), list(Array.isArray(pending.skill) ? pending.skill : pending.skill?.files).map((f) => String(f?.text ?? '')).join('\n\n'));
  if (wasLeft(context)) throw gone();
  return { run: d.runId, result: d.result };
}

// ---------- drawing: what stands beside the steps, saved by a person's hand ----------
export function saveCanvas(context: Context, user: User, body: Item) {
  if (Object.keys(body).some((k) => !['base', 'canvas'].includes(k))) throw shut('canvas_invalid', 'A canvas is saved with the revision it was drawn on.', 400);
  const now = written(context);
  if (body.base !== now.print) throw shut('canvas_stale', SAID.drawn, 409, { stale: true });
  const members = (context.db.prepare('SELECT user_id AS id FROM project_members WHERE project_id = ?').all(context.project.id) as { id: number }[]).map((x) => x.id), owner = ownerIdOf(context.db, context.project.id);
  const sent = body.canvas as Item | null, places = now.canvas.places; // where the steps stand is kept when the drawing says nothing of it
  const canvas = cleanCanvas(sent && typeof sent === 'object' && !Array.isArray(sent) && sent.places === undefined && places ? { ...sent, places } : sent, now.draft, owner === null ? members : [...members, owner]);
  saveFile(context, user, { path: CANVAS_FILE, base: now.canvasRev, value: canvas });
  return { ok: true, print: written(context).print };
}

// ---------- deciding: a person's press, asked of nobody ----------
export function decide(context: Context, user: User, body: Item) {
  const what = body.what, run = String(body.run ?? ''), now = written(context), thread = list(now.talk.thread), i = thread.findIndex((x) => x.runId === run && isProposal(x)), item = thread[i];
  if (!['apply', 'decline', 'undo'].includes(what)) throw shut('no_such_press', 'There is no such press.', 400);
  if (!item || keptOf(context.db, run)?.project !== context.project.id) throw shut('proposal_gone', SAID.gone, 404);
  if (busy.has(context.project.id)) throw shut('busy', SAID.wait);
  return settleNow(context, user, body);
}
function settleNow(context: Context, user: User, body: Item, more: Item = {}) {
  const what = body.what, run = String(body.run ?? ''), now = written(context), thread = list(now.talk.thread), i = thread.findIndex((x) => x.runId === run && isProposal(x)), item = thread[i];
  const title = titleOf(context, run, item);
  if (what === 'undo') {
    if (now.talk.undo?.run !== run || now.talk.undo.print !== now.print) throw shut('undo_closed', SAID.undo);
    if (takeBack(context, user, now, run, title)) { decided(context, run, 'Undo', user, {}); return { ok: true, print: written(context).print }; }
    if (!isFirst(item)) undoChange(context, user, { run }); else {
      writeDraft(context, user, now, now.talk.undo.draft); const after = written(context);
      writeTalk(context, user, after, { ...after.talk, undo: null, runId: null, thread: put(thread, i, { ...item, kind: 'draft', state: 'undone' }) }); decided(context, run, 'Undo', user, {});
    }
    keepBack(context, user, now, run, title);
    return { ok: true, print: written(context).print };
  }
  if (!isOpen(item)) throw shut('proposal_closed', SAID.closed);
  if (what === 'decline') {
    if (!isFirst(item)) discardChange(context, user, { run }); else { writeTalk(context, user, now, { ...now.talk, thread: put(thread, i, { ...item, state: 'discarded', by: user.displayName, decidedAt: nowIso() }) }); decided(context, run, 'Discard', user, {}); }
    return { ok: true, print: now.print };
  }
  const old = staleWhy(context, item, now); if (body.print !== item.print || old) throw shut('proposal_stale', old ?? SAID.stale, 409, { stale: true });
  const ticked = list(body.ticked).map(Number).filter(Number.isInteger), you = list(body.you).map(String), seen = sidesOf(context, item, now, { ticked });
  if (!seen) throw shut('proposal_gone', SAID.gone, 404);
  // an approver is named by a press alone, and only where the proposal waits for one
  const waits = you.length ? leftOf(context, user, seen, now).filter((r) => r.kind === 'noApprover').map((r) => r.step) : [];
  if ((body.you !== undefined && !Array.isArray(body.you)) || you.some((id) => !waits.includes(id))) throw shut('no_such_press', 'Only an approval that waits for a person can be taken on here.', 400);
  const s = you.length ? sidesOf(context, item, now, { ticked, you: { user: user.id, steps: you } })! : seen;
  if (s.wrong.length) throw shut('proposal_invalid', `${SAID.invalid} ${s.wrong.map((w) => w.words).join(' ')}`, 409, { wrong: s.wrong });
  const at = nowIso(), draft: Draft = { ...s.after, cases: s.after.cases.map((c) => (s.kept.whole || s.before.cases.some((y) => y.id === c.id) ? c : { at, ...c })) }, canvas = s.canvas.after, print = printOf(draft, canvas), first = isFirst(item), f = s.kept.first, fill = s.fill;
  const line = first ? { ...item, ...more, kind: 'built', first: true, state: 'applied', by: user.displayName, decidedAt: at, revision: print } : { ...item, state: 'applied', ticked, rows: s.rows, lacks: s.laid!.lacks, by: user.displayName, decidedAt: at, revision: print };
  // asked: what waits for a person's answer · filled: what the agent wrote beside the steps, as it wrote it, so that a later request may take such a step away again
  const kept = fill ? new Set(fill.left?.map((r) => r.id)) : new Set<string>(), asked = { ...unanswered(now.talk.asked, s.said?.answered), ...Object.fromEntries(Object.entries(fill?.asked ?? {}).filter(([id]) => kept.has(id))) }, wrote = new Set([...Object.keys(fill?.patch.owes ?? {}).filter((id) => !list(s.kept.byPerson).includes(id)), ...(fill?.words ?? []).flatMap((x) => x.steps)]);
  const tried = { ...now.talk.tried, ...fill?.tried };
  const filled = Object.fromEntries([...Object.entries(now.talk.filled ?? {}).filter(([id]) => canvas.steps[id]), ...[...wrote].filter((id) => canvas.steps[id] && !you.includes(id) && (!s.canvas.before.steps[id] || JSON.stringify(s.canvas.before.steps[id]) === JSON.stringify(now.talk.filled?.[id]))).map((id) => [id, canvas.steps[id]])]);
  // cannot, wants, aside: what the Architect says is not done, what has to be written down, and what of it nobody wants (lacks.ts)
  const { cannot, wants, decide, aside } = saidAfter(now.talk, s.said), beside = { ...(decide?.length || now.talk.decide ? { decide } : {}), ...(cannot?.length || now.talk.cannot ? { cannot } : {}), ...(aside?.length || now.talk.aside ? { aside: aside?.length ? aside : undefined } : {}) };
  const talk = { ...now.talk, ...beside, ...(first ? { by: 'architect', brief: f.brief, wants, requirements: f.requirements, wanted: f.wanted, pending: null, setup: undefined, at, runId: run } : s.laid!.requirements ? { requirements: s.laid!.requirements } : {}), undo: { run, print, draft: now.draft }, ...(item.from ? { from: item.from } : {}), ...(Object.keys(asked).length || now.talk.asked ? { asked } : {}), ...(Object.keys(tried).length || now.talk.tried ? { tried } : {}), ...(list(s.kept.settled).length ? { requirements: settled(s.laid?.requirements ?? now.talk.requirements, s.kept.settled) } : {}), ...(Object.keys(filled).length ? { filled } : {}), thread: put(thread, i, line) };
  const name = first ? newName(context, f.brief, item.name) : null, project = { ...(name ? { name } : {}), ...(fill?.goal || (first && f.goal) ? { goal: fill?.goal || f.goal } : {}) };
  applyPack(context, user, now, { run, title, draft, canvas, print, project, words: fill?.words ?? [], talk });
  if (fill) keep(context.db, run, { ...s.kept, fill: { ...fill, left: leftOf(context, user, s, now).filter((r) => r.kind !== 'client') } }); // what it still lacked as it was applied
  decided(context, run, 'Apply', user, { ...(ticked.length ? { input: `ticked: ${ticked.map((n) => n + 1).join(', ')}` } : {}), output: [...draft.steps.map((x, n) => `${n + 1}. ${x.name}`), ...(fill?.words ?? []).map((x) => `${x.kind} (draft): ${x.name}`), `revision ${now.print} → ${print}`].join('\n') });
  return { ok: true, print: written(context).print };
}
/** what a person settled on the card stands with the requirements, so that no later answer of the agent asks or guesses it again */
const settled = (r: Item | null | undefined, more: string[]): Item => ({ goal: '', inputs: [], outputs: [], ...r, constraints: [...list(r?.constraints).filter((x) => !more.includes(x)), ...more] });
/** a project whose name is only the first words of its brief takes the name the proposal gave; one a person typed stays */
function newName(context: Context, brief: string, name: unknown): string | null {
  const to = [...str(name, 200)].slice(0, 60).join('');
  return to && to !== context.project.name && brief.replace(/\s+/g, ' ').toLowerCase().startsWith(context.project.name.toLowerCase()) ? to : null;
}
const put = (thread: Item[], i: number, x: Item): Item[] => thread.map((y, n) => (n === i ? x : y));
