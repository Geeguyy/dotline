// What a workflow of this project may be made of, here and now: the kinds of step, the kinds of field (files too), the tools of the app, the systems of the company, its registered made tools with
// their version, inputs and outputs, the scripts the owner of the app allowed, where a step may run, how a job may begin, and what this machine cannot do. Generated from what is really there, every
// time it is asked: the Architect is given it with each question (draft.ts promptOf), and its orders never carry a list of their own, so that a sentence such as "the app cannot read files" cannot
// outlive the day the app learned to. The same words for the Architect and for the slots of its team (appAgents/slots.ts).
import type { Context } from '../context.ts';
import { KIND_WORDS, MOST, type Accept } from '../uploads.ts';
import { entriesOf } from '../local/allow.ts';
import { BUILT_TOOLS, type ToolHere } from './draft.ts';
import { systemsFor } from '../connectors/connectors.ts';
import { modeOf } from '../../studio/mode.js';
import { DEFAULT_MAX_ROUNDS } from '../versions.ts';
import { MADE_LANGUAGE, MADE_OFF, madeHere, madeOn, madePrograms } from './madeHere.ts';

export type FileKind = Accept;
export const FILE_KINDS: FileKind[] = ['image', 'video', 'sound', 'table'];
/** a kind of value a made tool takes or gives (CONTRACT-TOOLS.md ToolSpec) */
export const VALUE_KINDS = ['text', 'number', 'json', 'video', 'sound', 'image', 'table'] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];

export type Means = {
  /** who does the work. client: the own AI of the person, over MCP, with its own tools (Build Workflow, studio/mode.js contract) · app: this app runs the steps (Build App) */
  by: 'client' | 'app';
  /** the kinds of step a draft may hold */
  steps: string[];
  /** fields of the form; files: what a file field takes, and how large */
  fields: { kinds: string[]; files: { kind: FileKind; words: string; mostMb: number }[] };
  /** every tool a step may name: built-in, systems, registered made tools, allowed scripts */
  tools: ToolHere[];
  /** whether a tool that is missing may be asked for, built and tried here, and with what */
  made: { on: boolean; why: string | null; language: string; programs: string[] };
  /** where a step may run */
  where: { app: string; client: string };
  /** how a job may begin */
  starts: string[];
  /** what nothing here can do: no tool, no program, no step */
  cannot: { what: string; why: string }[];
};

const MB = 1024 ** 2;
/** programs a made tool may use: only those the machine's own config names (local/config.json "madeTools.programs"), never one found on PATH */
const PROGRAMS = ['ffmpeg', 'ffprobe'];
/** what kind of work needs which program; none of these is in the list of programs a made tool may use, so nothing on this machine does it */
const NEVER: { what: string; why: string }[] = [
  { what: 'turn speech into text (transcribe) on this machine', why: 'no program here does it, and a made tool may use only the standard library and the programs named here. Only a client step can ask the own AI of the person for it, and code cannot know beforehand whether that AI can' },
  { what: 'make a picture, a sound or a video from words', why: 'no generator runs here; a made tool may change a file that was given, not invent one' },
  { what: 'send mail or messages, post, call or pay', why: 'nothing here sends anything out of the app' },
  { what: 'open a web page, search the internet or call a service', why: 'steps and made tools have no network; a system of the company is only read, through its own connection' },
];

/** what this project's workflows may be made of now: what every project of this machine has, and the systems, made tools and scripts of this one */
export function meansOf(context: Context): Means {
  const plain = meansPlain(context.config, context.project.kind), made = madeHere(context);
  const systems: ToolHere[] = systemsFor(context, context.project).filter((x) => x.state !== 'off').map((x) => ({ id: `system:${x.code}`, name: x.name, in: x.takes, words: `reads the company's system "${x.name}" (only reads). Gives the lines it found.`, builtIn: false, sort: 'system' }));
  const scripts: ToolHere[] = context.config.localScripts ? scriptsAllowed(context) : [];
  return { ...plain, tools: [...plain.tools, ...systems, ...made.tools, ...scripts] };
}
/** what a workflow of any project of this machine may be made of, without a project in hand (the owner's Playground, measuring an agent): the same words as for a project that has no system, made tool or script of its own. kind: what is built, 'app' unless it is said */
export function meansPlain(config: Pick<Context['config'], 'runners'> & { madeTools?: unknown }, kind: string = 'app'): Means {
  // a machine whose config says only true (a test) has no programs of its own there: its runners are read
  const on = madeOn(config), has = config.madeTools === true ? config.runners ?? {} : madePrograms(config) as Record<string, string>;
  const programs = PROGRAMS.filter((p) => typeof has[p] === 'string' && has[p]);
  return {
    by: modeOf({ mode: kind }).contract ? 'client' : 'app',
    steps: ['ai', 'check', 'ask', 'sort', 'gate', 'tool'],
    fields: { kinds: ['text', 'long', 'number', 'choice', 'file'], files: FILE_KINDS.map((kind) => ({ kind, words: KIND_WORDS[kind], mostMb: Math.round(MOST[kind] / MB) })) },
    tools: BUILT_TOOLS.map((t) => ({ ...t, sort: 'built' as const })),
    made: { on, why: on ? null : MADE_OFF, language: MADE_LANGUAGE, programs },
    where: { app: 'the app runs it (the default)', client: 'only the own AI of the person who started the job over MCP does it, and gives typed outputs that code checks like a tool\'s. A job started from the web page stops before such a step, with plain words' },
    starts: ['a person fills in the form on the web page', 'the own AI of a person over MCP (a released workflow)', 'by the clock, set by the owner of the workflow once it is released, when no file must be given'],
    cannot: NEVER,
  };
}

/** scripts of the project's own folder local/ that the owner of the app allowed and that have not changed since as far as the database knows: the content is looked at again before each run */
function scriptsAllowed(context: Context): ToolHere[] {
  const { entries } = entriesOf(context.project), open = new Set((context.db.prepare('SELECT entry FROM local_approvals WHERE project = ? AND ended_at IS NULL').all(context.project.id) as { entry: string }[]).map((r) => r.entry));
  return entries.filter((e) => e.entry && open.has(e.id)).map((e) => ({
    id: `script:${e.id}`, name: e.entry!.name, sort: 'script' as const, builtIn: false,
    in: Object.entries(e.entry!.in).map(([id, x]) => ({ id, name: id, kind: x.kind })),
    outs: [{ id: 'out', name: e.entry!.out.kind, kind: e.entry!.out.kind }],
    words: `a script of this project that the owner of the app allowed (${e.entry!.about || e.entry!.name}). It reads the fields of the form with exactly these ids: ${Object.entries(e.entry!.in).map(([id, x]) => `${id} (${x.kind})`).join(', ') || 'none'}. It gives ${e.entry!.out.kind}.`,
  }));
}

const io = (xs: { id: string; name: string; kind?: string; must?: boolean }[] | undefined): string => (xs?.length ? xs.map((p) => `${p.id}${p.kind ? ` [${p.kind}]` : ''}${p.must === false ? ' (may be empty)' : ''} (${p.name})`).join(', ') : 'none');
/** one line of a tool, as the Architect reads it in <tools> */
export const toolLine = (t: ToolHere): string => `${t.id} · ${t.name} · inputs: ${io(t.in)}${t.outs ? ` · outputs: ${io(t.outs)}` : ''} · ${t.words}`;

/** the means in words, for the block <means>: everything but the tools, which stand in <tools> */
export function meansWords(m: Means): string {
  const client = m.by === 'client';
  return [
    client ? `Who does the work: the own AI of the person (such as Claude Code or Codex), over MCP, with its own tools, programs, files and network. dotline hands it the orders of each step, checks what it hands in, asks a person to approve, and keeps the record. So a step of work is an "ai" step with where "client"; it says in "ability" what that AI must be able to do, and in "outputs" what it hands back, so that a check or a person can judge it.` : null,
    client ? `Kinds of step: ${m.steps.join(', ')}. A "tool" step names one tool of the list of tools exactly.` : `Kinds of step: ${m.steps.join(', ')}. A "tool" step names one tool of the list of tools exactly, or a tool that is wanted (wanted:<id>).`,
    `Fields of the form: text, long, number, choice, and file. A file field takes one file of one kind: ${m.fields.files.map((f) => `${f.kind} = ${f.words}, at most ${f.mostMb.toLocaleString('en')} MB`).join('; ')}.`,
    `Sources a step reads: field:<name of a field> (a file field too) · answer · fact:<name of a line a tool before gave> · message · file:<id of a step before>.<id of a file output of its tool>. Steps are s1, s2, … in the order you write them.`,
    client
      ? 'A tool that the list of tools lacks is not a reason to stop, to ask, to write "cannot" or to write "wanted": the own AI of the person brings it. "wanted" stays empty. What that AI says of its own work is no proof: a rule that has to hold needs a check that reads what it handed in, or a person.'
      : m.made.on
      ? `Tools that are missing may be built here: write each in "wanted" as a spec without code (purpose, inputs, outputs with kinds ${VALUE_KINDS.join('/')}, programs, packages, why nothing in the list of tools does it). A person approves building it, an independent evaluator tests it, and a person registers it; until then the step that names it is a hole that is named, and the rest of the draft stands. Language ${m.made.language}, standard library only; programs it may use: ${m.made.programs.join(', ') || 'none on this machine'}. No network, ever.`
        : `Tools that are missing cannot be built on this machine now (${m.made.why ?? 'switched off'}). Still write each in "wanted" as a spec without code: a person reads it, and the step that names it stays a named hole.`,
    `Where a step runs: app = ${m.where.app}; client = ${m.where.client}.`,
    `How a job begins: ${m.starts.join('; ')}.`,
    `When the person at a gate does not approve, they write what to change, and the job begins again at the first step with those words given to the AI: at most ${DEFAULT_MAX_ROUNDS} rounds for one job, the first counted. After that they approve, or mend the words themselves. So doing the work again after a "no" is there already: it takes no step, no field, no question, and is never a "cannot". A limit of the brief that is lower than that is said in the orders of the gate.`,
    client ? 'A file or a value of the form is given when the workflow runs. The design says only its kind and its limits; that it is not given yet is no fault and no question.' : null,
    client ? `What dotline itself does not do and a client step can: ${m.cannot.map((c) => c.what).join('; ')}. "cannot" is only for what the own AI of a person could not do with any tool, or must not do.` : `What this machine cannot do, neither a step of the app nor a made tool: ${m.cannot.map((c) => `${c.what} (${c.why})`).join('; ')}. "cannot" is only for what neither a tool (built-in, made or wanted) nor a client step can do.`,
  ].filter(Boolean).join('\n');
}
