# What a workflow still lacks: the common contract, version 1.1

Code: `server/studio/missing.ts` (types and rules, tested in `tests/missing.test.ts`).
There is one list, `lacksOf` in `server/studio/lacks.ts`. It stands at `projects[].lacks` of `GET /api/studio/world`, and at `missing` of the MCP doors. No second list.

## A row
What was there stays (`id, kind, step, field, text, group, blocks, open`). `text` says what is missing. New on every row:

| Field | Says |
|---|---|
| `sort` | `decide` a person chooses · `agent` the agent mends it alone · `input` the real thing is given at the run · `ability` the outside AI must be able to · `connect` something is not connected |
| `stops` | `design` the workflow is not whole · `run` it is whole, one run needs this · `null` nothing |
| `why` | one sentence; never empty for `decide` |
| `choices` | for `decide`: 2 to 4 of `{ value, label, effect }`; empty means free words |
| `advice` | the value of one choice, or null when there is no honest advice |

Rules
1. Only `stops: design` makes a workflow unfinished. `input`, `ability` and `connect` are never shown or counted as a fault of it, and never lead to a press that asks the agent.
2. Whether a tool is an `ability` or a `connect` follows from who does the work (`modeOf(project).contract`), never from the kind of work.
3. Contradictory rules in the source are a `decide` with `stops: design` and `advice: null`. Nobody guesses.
4. Something the source already answers is never a row.

## The Architect's form (`server/architect/draft.ts`)
`draft` gets `decide: [{ step, what, why, choices: [{ value, label, effect }], advice }]`: all questions, in one answer, beside the whole draft. An empty list = nothing to ask. `advice` empty = none.
`result: "ask"` stays for a request that is too thin to draft at all. An older version of the Architect gives no `decide`; then the list is empty and all works as before.
`<means>` says who does the work here. In Build Workflow: the person's own AI, over MCP, with its own tools; a step says what it must be able to do in its text field `ability` (only with `where: client`), and `wanted` is not used: code turns a tool an older version still asks for into such a step.
Where a question has an advice, the draft is written as it is when the advised choice holds, so taking every advice needs no further AI call.

## One card, one press
`POST /api/studio/projects/:project/answers` takes `{ base, answers: [{ id, value }] }`, every `decide` row of the card at once; `value` is a choice or the person's own words. It answers `{ state: 'done' | 'waits' | 'refused', run, lacks }`.
- The press is a person's, and covers what the card showed: the answered rows and the steps they name. What the agent changes beyond that waits as a proposal for Apply (`waits`), as today.
- What a person wrote is not taken away; no note, Skill or approval is approved unless its whole words stood on the card.
- A stale `base` is refused. Nothing is written when any answer is refused.

## Input at the run
The design keeps kind and limits of a field only. Over MCP the person's AI gives `Handed` (`name, kind, bytes, sha256`): dotline checks it against kind and limits, keeps it with the run, and takes neither the file nor its path. (The doors in `server/capability`, `server/studio/sessions.ts`.)

## Proof
Each rule of each step gets a `Proof`. `said` is what the outside AI says of itself. `checked` is who saw it: code of dotline, a person, or nobody.
`missing`: nothing came. `unproved`: something came and nobody could check it. Neither passes (`passed`). (`server/studio/proof.ts`; the pages show `said` and `checked` apart.)

## Rounds
The agent mends `agent` rows by itself, at most as many rounds as today (`fill.ts`). A row that comes back the same (same `id`, same `text`, same draft) ends the rounds, and the reason is said.
