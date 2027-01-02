// The kinds of step a workflow may have, each as one function: kind → run(at, step, state). The runner (workflow.ts) goes through the steps of a flow and knows no kind by name.
//   it tells what it did with at.done(...), which becomes one row; it changes the state, which is all that the steps after it (and a round that goes on later) know of it
//   it may answer { wait }: the round stops there until a person, the AI of a client (MCP) or a long task has done its part, and { ask }: questions back to whoever sent the job
// A new kind is one line in KINDS. Everything in the state must survive JSON: it is kept in SQL (runs.kept) after every step.
import { inJob } from '../appAgents/door.ts';
import { checkBanned, checkLength, judgeReply } from '../checks.ts';
import type { Context } from '../context.ts';
import type { AskResult } from '../llm.ts';
import type { FlowStep } from '../project.ts';
import { aiFor, stepOn, type Version } from '../versions.ts';
import { checkCitations, clausesOf, type CitedSentence } from './cite.ts';
import { draftReply } from './draft.ts';
import { missingInfo, type Answer } from './info.ts';
import { gate, MADE, type Lang, type To } from './made.ts';
import { sortRisk, type Risk } from './risk.ts';
import { sentAndAnswer } from './said.ts';
import { tryStep } from '../local/try.ts';
import { tool } from './tool.ts';
import { drawn } from './drawn.ts';

import type { ClientState } from '../capability/turn.ts';
import type { MadeFile } from '../made/step.ts';

export type Wait = 'person' | 'client' | 'task';
/** what a round knows after a step */
export type RoundState = {
  draft: string;
  sentences: CitedSentence[] | null; // null = this version does not cite
  risk: Risk | null;                 // null = this version does not sort by risk
  strict: boolean;                   // the draft went the strict way: the AI check then adds the strict rule
  failed: number;                    // checks that did not pass so far
  asking: string[];
  waits: Wait | null;                // what the step it stands at waits for
  marks: string[];                   // set by a step that sorts; a later step says onlyWhen
  // ----- of a workflow made on the pages (made.ts) -----
  named: string[];                   // the notes the answer says it came from
  set: boolean;                      // the answer is one the maker set beforehand: no AI step changes it any more
  gave?: { step: string; name: string; text: string; outs?: string[]; read?: string[]; used?: string[] }[]; // (outs: its declared outputs; read, used: the notes it was given, and those of them it says it used) what each AI step gave, the newest last: a later one reads them all (made.ts workOf)
  outs?: { id: string; name: string; value: string }[]; // where a workflow gives more than one thing: each as it went into the draft, so a test case can speak of one (evals.ts judgeCase)
  skipped?: string[];                // steps this round did not come to because of their condition
  unseen?: string[];                 // names of pictures an AI got the name of, and not the picture: a test case does not pass on that (evals.ts judgeCase)
  lost?: string[];                   // names of declared outputs that came out empty: a test case fails on them (evals.ts judgeCase)
  redone: boolean;                   // what a person asked to change was given to the first AI step
  to: To | null;                     // whom it waits for; null: whoever sent the job
  does: string;                      // what that person is asked to do
  read: { to: string; draft: string } | null; // who read which words last
  // ----- of work on this machine (../local/) -----
  list: boolean;                     // the gate it stands at asks about every row of a list (../local/lists.ts)
  prior: { answer: 'yes' | 'no' | 'edit'; text?: string }[] | null; // how the rows were answered before, when somebody came back to them (../local/rows.ts)
  machine: boolean;                  // a script made something: the round can go back for one part of it, also after it ended
  again: { part: string; gate: string } | null; // one part is being made again, until the round is back at this gate
  // ----- of tools (tool.ts) -----
  facts: { from: string; name: string; value: string }[]; // what tools found, for the steps after them
  bounced: boolean;                  // a step failed and the round went on with a later one: until somebody writes new words, the answer is still the one that did not pass
  // ----- of a job done by the person's own AI (../capability/turn.ts) -----
  client: ClientState | null;        // the step it stands at: what the client has answered, and the question that is open
  // ----- of made tools (../made/step.ts); a state kept before them has neither -----
  files?: MadeFile[];                // files made tools gave, by step and output, for a later step's 'file:<step>.<output>'
  tryRound?: string;                 // a try keeps those files in a folder of its own, by this name
};
export const newState = (): RoundState => ({ draft: '', sentences: null, risk: null, strict: false, failed: 0, asking: [], waits: null, marks: [], named: [], set: false, redone: false, to: null, does: '', read: null, list: false, prior: null, machine: false, again: null, facts: [], bounced: false, client: null });

/** called: an AI was asked and gave no answer: the row says so, or the call would be counted nowhere */
export type Said = { name?: string; input: string; output: string; ask?: AskResult; path?: string; called?: true };
/** what a step is given: the message as the steps read it, the version, and what a person asked to change in the round before */
export type At = {
  context: Context; version: Version; message: string; input: Record<string, string>; answers: Answer[];
  feedback?: string | null; before?: string | null; knownRisk?: Risk | null;
  lang: Lang;         // of whoever receives the answer
  codes: Record<string, string>; // the same as input with a choice by its code, as a script of this machine gets it (../local/)
  job?: string;       // none: a try, with nothing of it kept
  files?: Record<string, string>; // a try or a test: the file of a field by its id (workflow.ts RoundInput.files)
  held?: unknown;     // a test: the case as it is kept
  mostTries: number;  // how often one question may be asked at all (queue.ts triesOf)
  done: (ok: boolean | null, detail: string, said: Said) => void;
};
export type Stop = { wait: Wait } | { ask: string[] } | { goto: string } | void;
export type KindRun = (at: At, step: FlowStep, state: RoundState) => Promise<Stop> | Stop;

export const KINDS: Record<string, KindRun> = {
  'info-check'({ version, message, answers, done }) {
    const rules = version.config.infoRules;
    // asked once already: the answers are in the message now, so it is not asked again
    const found = answers.length ? { questions: [], detail: 'ลูกค้าตอบคำถามแล้ว' } : missingInfo(rules, message);
    done(null, found.detail, { input: `ข้อความ:\n${message}\n\nกฎ:\n${(rules ?? []).map((r) => `- ถ้าพูดถึง ${r.when.join('/')} ต้องมี ${r.has}`).join('\n')}`, output: found.questions.join('\n') || 'ครบ' });
    return found.questions.length ? { ask: found.questions } : undefined;
  },
  async 'risk-sort'({ context, version, message, knownRisk, done }, _step, state) {
    const risk = knownRisk ? { ...knownRisk, ask: undefined, why: `${knownRisk.why} (ตัดสินไว้ในรอบก่อน)` } : await sortRisk(context, version.config, message);
    const way = risk.level === 'high' ? 'ทางเข้ม' : 'ทางปกติ';
    state.risk = { level: risk.level, why: risk.why, by: risk.by };
    done(null, `${way} (${risk.by === 'code' ? 'โค้ดตัดสิน' : 'AI ตัดสิน'}): ${risk.why}`, risk.ask ? { ...sentAndAnswer(risk.ask), ask: risk.ask } : { input: `ข้อความ:\n${message}`, output: `${way}: ${risk.why}` });
  },
  async 'llm-draft'({ context, version, message, feedback, before, done }, step, state) {
    const strict = state.risk?.level === 'high' && Boolean(step.strictMapStep) && stepOn(version.config, step.strictMapStep as string);
    const drafted = await draftReply(context, version, { message, strict, feedback, before });
    state.strict = strict;
    state.draft = drafted.draft;
    if (drafted.sentences) state.sentences = drafted.sentences.map((s) => ({ ...s, found: true, clause: null }));
    done(null, drafted.ask.note, { name: strict ? `${step.name} (ทางเข้ม)` : step.name, ...sentAndAnswer(drafted.ask), ask: drafted.ask });
  },
  'check-cite'({ version, done }, _step, state) {
    const result = checkCitations(state.sentences ?? [], clausesOf(version.notes));
    state.sentences = result.items;
    done(result.ok, result.detail, { input: result.items.map((s) => `${s.text}\n  ← ${s.source || '(ไม่อ้าง)'}`).join('\n'), output: result.detail });
  },
  'check-banned'({ version: { config }, done }, _step, state) {
    const result = checkBanned(state.draft, config.banned);
    done(result.ok, result.detail, { input: `ร่าง:\n${state.draft}\n\nคำต้องห้าม: ${config.banned.join(', ')}`, output: result.detail });
  },
  'check-length'({ version: { config }, done }, _step, state) {
    const result = checkLength(state.draft, config.maxLength);
    done(result.ok, result.detail, { input: `ร่าง:\n${state.draft}\n\nยาวได้ไม่เกิน ${config.maxLength} ตัวอักษร`, output: result.detail });
  },
  async 'llm-judge'({ context, version, message, done }, _step, state) {
    const { config } = version, rule = state.strict && config.strictRule ? `${config.aiRule} ${config.strictRule}` : config.aiRule, { agent, none } = inJob(context, config, 'judge');
    if (!agent) return done(false, none, { input: `ร่าง:\n${state.draft}`, output: none });
    const result = await judgeReply(context.llm, { message, reply: state.draft, rule, notes: version.notes, ...aiFor(config, 'judge'), agent });
    done(result.ok, result.detail, result.ask ? { ...sentAndAnswer(result.ask), ask: result.ask } : { input: `ร่าง:\n${state.draft}`, output: result.detail });
  },
  gate,
  ...MADE,
  // ----- M2 -----
  'local-script'(at, step, state) {
    if (!at.job) return tryStep(at, step, state); // a try or a test: nothing runs
    state.machine = true;
    state.read = null; // what a person has read is not what this makes: the gate after it asks them again
    return { wait: 'task' };
  },
  // ----- M4 -----
  tool: (at, step, state) => tool(at, step, state), // asked when they run: these files and this one read each other
  drawn: (at, step, state) => drawn(at, step, state),
};
