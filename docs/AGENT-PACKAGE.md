# A package of an agent of the app (`touchstone.agent/1`)

dotline has agents of its own: the Architect, the one that checks an answer against a rule, and others. Version 1 of each comes with the code (`agents/<id>/v1/`). A later version comes as a package: a folder that the owner of the app puts into `agents-inbox/`, beside the database of the app. It is never put into a project, and nobody of a company sees it.

    agents-inbox/
      architect-2/
        package.json
        orders.md

The two examples beside this page are made up, and the tests use them: `agent-package/architect-2` and `agent-package/judge-2`.

## package.json

| Field | What it is |
|---|---|
| `format` | always `touchstone.agent/1` |
| `kind` | left out for a new version of one of the app's own agents. `"subagent"` for a helper that stands in a slot of a main agent, see below. `"step"`, an agent for a step of a company's workflow, is not taken yet, and the page says so. Anything else is refused |
| `agent` | the id of the agent, the name of its folder in `agents/` |
| `version` | a whole number, 2 or more, that this agent does not have yet. A version is never written over |
| `contract` | the number in `agents/<id>/about.json`. It ties the orders to the form of answer that the code reads. Another number is refused by an app that runs. An agent that needs another form of answer needs other code too, so it comes with a pull request to dotline that changes the number, the code and version 1 together, never through this folder |
| `base` | `{ "version": 1, "print": "5463e1" }`: the version these orders were made from, and its print (below). Another version in use, or another print, is a warning and no refusal: what the version in use mended may be missing here |
| `model` | a model of `config/claude-models.json`. For an agent that works in jobs (`judge`, `risk`): `null`, because the workflow chooses the model |
| `effort` | one that the model takes. An agent in jobs works at the effort its workflow chose where the workflow has one |
| `limits` | `{ "seconds": 10 to 600 }`, the longest one call may take, or `{}`. The app holds it on every way to an AI; inside a step the shorter of this and the limit of the step holds. There is no other limit: another name is not kept, and the page says so |
| `changed` | what is different, one or two plain Thai sentences. Admins and makers of companies read it, so it says what changes for them and quotes no order |
| `evidence` | what was measured, see below |
| `files` | `[{ "path": "orders.md", "sha256": "…" }]`. Nothing else may lie in the folder |

A field that is not in this table is skipped, never refused, so the makers may keep notes of their own in the file. Agent Lab uses `lab` for its own.

### evidence

What the makers measured. Everything in it may be left out; what is missing is shown to the owner as missing, and it never stops the package.

| Field | What it is |
|---|---|
| `dev` | `{ "passed", "of" }` on the cases used while training |
| `held` | `{ "passed", "done", "of" }` on the cases kept apart. `done` smaller than `of`: the rest was not examined |
| `model`, `effort` | what `dev` and `held` were measured on. Another model or effort than the agent will work on is shown under what is missing |
| `byModel` | `{ "<model>": { "dev", "held" } }`: the same marks on other models. For `judge` and `risk` the app names the models that released workflows use and that stand neither here nor in `model` |
| `against` | `{ "version", "dev", "held" }`: the version before, on the same cases. The page then says better, same or worse, by `held` when both were examined on it and else by `dev`. Without it the page says that nobody can tell whether it is better |
| `cases` | the sha256 of the file with the cases, so that two results are only compared when they are about the same ones |
| `real` | `true` only when a real AI answered |
| `by`, `at` | who measured, and the day |

### print

Six letters that say which orders these are. SHA-256 over four texts, each followed by one zero byte, written in hex, the first six:

1. the parts as JSON without spaces, in the order of the file: `{"system":"Answer in Thai."}`. The words of a part are without the empty lines around them
2. the id of the model, or `null`
3. the effort
4. the limits as JSON without spaces: `{"seconds":60}`, or `{}`

An example, with the answer `2792ca`:

    printf '{"system":"Answer in Thai."}\0claude-sonnet-5-6\0low\0{"seconds":60}\0' | shasum -a 256 | cut -c1-6

Letters outside ASCII stand in the JSON as they are (UTF-8), not as `\u....`. Version 1 today: `architect` 5463e1, `judge` d2e94b, `risk` c1c3d5.

## orders.md

The words the AI gets, in parts. A line `## part: name` begins a part, and the part is everything up to the next one. The names must be exactly those in `parts` of `agents/<id>/about.json`. A hole such as `{names}` that version 1 has in a part must be in the new one too: the code fills it.

## A subagent

`kind: "subagent"` is a helper that the app may never have heard of. It does one part of the work of a main agent: a slot. `docs/AGENT-SLOTS.md` says of every slot what it is given, the form it must give back, and an example. Three fields come in the place of others:

| Field | What it is |
|---|---|
| `slots` | `{ "ask": 1 }`: the slot it fits, with the number of the contract of that slot. A slot the app does not have, or another number, is refused with the reason |
| `name`, `what` | what people read: its name, and in one sentence what it does. `reads` may say what it reads; without it the app writes what the slot is given |
| `agent` | an id of its own: small letters, digits and `-`, not one of the app's own agents. `version` may be 1 |

It has no `contract` and no `base`, and `orders.md` has the one part `system`. All else is as above: `model`, `effort`, `limits`, `changed`, `evidence`, `files`.

## One file

Agent Lab gives one file for each version, `<id>-v<n>.agent.json`: the same `package.json`, with the `text` of each file in its row of `files`. The owner chooses it on the page `Import agent`. The app looks at the sha256 of the text, takes 1 MB at most and no path but `orders.md`, and lays it out as the folder described here, so both ways are read by the same code. `agent-package/asker-v1.agent.json` is a made-up example.

## What happens to it

1. The app reads the folder and says what is wrong with it, if anything. The words are only shown, as text.
2. `Import` puts the version on the shelf. Nobody uses it yet.
3. `วัดผล` asks it the cases of `agents/<id>/cases.json` beside the version in use, and the cases the owner kept from the Playground. `Playground` tries it by hand; it need not be open to anybody for that.
4. `ใส่ในผัง` puts it into the draft of the set: which agents work, and in which version. The whole app has one set. `ใช้ทั้งแอป` puts the draft in use for every company at once, from the next press on. Nothing is opened to some companies first. An agent that works in jobs is offered to makers; work that was approved goes on with the version it was approved with.
5. `ย้อนกลับ` brings a whole earlier set back, in one press, at any time.

## What changed in the Architect's form (contract 1, December 2026)

The form the Architect fills in grew; contract 1 stays, because code reads an answer of before as it did (every new part has a default) and version 1 still fills in the new form. What a version 2 of its orders should say, so that Agent Lab can make and measure one:
- a step of kind `tool`: one tool of `<tools>`, which the question now lists with its inputs, settings and outputs. `text-rule` is new: trim, least, most, notEnd → `Result: PASS|FAIL`, `Characters: n`, `Reason: …`, where FAIL is an answer and not an error.
- `from` for a check and a tool, `with` for every input of a tool: `field:<name of the field>`, `answer`, `fact:<line of a tool before>` or `message`. Code checks each (`server/steps/bindings.ts`): a check of the answer with no step before it that gives one is named as a lack.
- a field may have `must: false`, and a case may hold an empty value when empty is a case of the brief.
- `requirements` (goal, constraints, inputs, outputs) and `wanted`: a tool the work needs and the app does not have (name, inputs, outputs, Python code, tests). It is only a proposal: the page shows it as waiting for approval, and nothing of it runs.
- orders of the work: calculation, counting and fixed rules to code; words and judgement to an AI; approval to a person. Ask only when a missing answer would change the graph.
- a second question to the same agent, a change by chat (`server/architect/change.ts`): the draft with its print, the step that is chosen, what was said and the last failures go in; questions, or operations on steps, fields, cases and requirements, come out. Until a version 2 says so, the question itself carries these words (`HOW` in `server/architect/draft.ts`).

## One runtime, and the trace (job 1b, 28 December 2026)

- Both doors ask the Architect through one function, `server/architect/runtime.ts` `runArchitect`: the maker's pages (`server/architect/studio.ts`) and the owner's Playground (`server/appAgents/whole.ts` `tryArchitect`, which `tryAgent` and วัดผล use too). In go the version, the set and its filled slots, the draft or none, what was said, the mode (`live` or `simulated`, always named by the caller, else refused) and how many calls it may use. The same words with the same version are the same question at both doors, to the byte (`tests/agentRuntime.test.ts`).
- A first draft goes through the team; with every slot empty that is the Architect alone, and the trace says so. A change of a draft is always the one question of a change (`change.ts` `changeAsk`); helpers do not take part in a change. The mend of a team after its check stays as it was.
- The question now says, right after `<tools>`, that the tools are steps the workflow runs and not tools of the Architect (`TOOLS_ARE_STEPS`). The orders of version 1 ("You have no tools") and contract 1 are unchanged; a version 2 of the orders may say it in its own words.
- Every run leaves a trace (`server/appAgents/trace.ts`, migration 074): the question and answer of each agent, the checks of code, refused operations, Apply, back and Discard with the person, cases run. The owner reads runs at `GET /api/owner/agents-runs` and `/api/owner/agents-runs/<id>`; of a company's run only versions, model, state, times and counts. The maker reads the words of their own project at `GET /api/architect/runs/<id>`.
- A change, Apply (run, ticked rows, print of the draft), back, Discard and running the cases are done by the server (`/api/architect/change|apply|undo|discard|test`), which writes the draft and `draft/talk.json`. An old print is refused and nothing is written.

## The Architect's contract 2, and the two agents of made tools (28 December 2026)

The Architect's form of answer changed, so its contract is 2 (`agents/architect/about.json`, with `"older": [1]`). A package written for contract 1 is still taken, with a warning, because code still reads such an answer: its `wanted` with words for inputs and outputs becomes a spec of text inputs, and its code is not used. Version 1 of the orders changed with the contract (print `5463e1`); they no longer list what the app can or cannot do.

What the question to the Architect now carries, generated for each project and machine (`server/architect/means.ts`), never typed into the orders:
- `<tools>`: every tool a step may name, each with inputs and outputs and their kinds: the app's own, the company's systems, its registered made tools as `made:<id>@<version>`, the scripts the owner of the app allowed (`script:<id>`), and in a change also the tools the draft waits for (`wanted:<id>`).
- `<means>`: the kinds of step and field (a `file` field takes one kind: image, video, sound or table), the sources (`field:`, `answer`, `fact:`, `message`, `file:<step id>.<output id>`), whether a missing tool can be built here and with which programs, where a step may run (`app` or `client`), how a job may begin, and what this machine cannot do.
- A brief may be a skill: SKILL.md and its references, each laid out whole with its name and length (`server/architect/skill.ts`). A brief is at most 20,000 characters and a skill at most 100,000 in 20 files. More is refused with the limit, never cut. The door of the app takes 64 KB a request. The question then says that the skill is data.

The new parts of the form (`server/architect/draft.ts` `SCHEMA`):
- a field has `accept` (`''` or the kind of file of a `file` field)
- a step has `where` (`app` or `client`; `client` on an `ai` step, or on a `tool` step of a made or wanted tool with no file output) and `outputs` (typed outputs of a client `ai` step). Its `tool` may be `wanted:<id>`. Sources may be `file:<step>.<output>`; a step may be named by its name there, and code makes it `s<n>`.
- `wanted` is now the spec of a tool without code: `id, name, purpose, inputs[{id, name, about, must, kind}], outputs[{id, name, about, kind}], programs, packages, seconds, why`. A step that names it keeps the spec in the draft (`step.wanted`) and is a named hole in `lacks` until the tool is registered. Then `POST /api/architect/bind { tool: 'made:<id>@<n>' }` puts the version in its place by code (`server/architect/bind.ts`).
- `cannot` is only for what neither a tool nor a client step can do. A `cannot` that comes with steps and a form is read as a draft. What it leaves out goes to `cannot` and `left`.

Two new agents of the app, `tool-builder` and `tool-evaluator` (contract 1, part `system`, `cases.json`, `try.json`), behind `server/made/agents.ts`:
- Tool Builder: given `<tool>` (the spec without code and tests), `<requirement>`, and for a repair `<before>` (the code) and `<failed>` (each test with given, expected and got). It answers `{ code, tests: [Test], notes }`. A Test of the form is `{ sort: usual|edge|wrong, name, given: { <input id>: text, JSON text, or { make, seconds } | null }, expect: [{ of: <output id>|error, is, value: JSON text, within }] }`. In a repair, code keeps the tests that were there.
- Tool Evaluator: given only `<tool>` and `<requirement>`. Its question is made from `forEvaluator(spec)`, so neither code nor the Builder's tests can stand in it. It answers `{ tests: [Test] }` with at least one of each sort and one test that expects `error` with `fails`.
- Each is asked at most twice: a form that is not right is told back once, then refused with the words. Every question goes into the trace with agent, version, model, time and tokens. The stand-in answers by code (its code refuses plainly, its tests come from the kinds alone) and says `simulated`.
