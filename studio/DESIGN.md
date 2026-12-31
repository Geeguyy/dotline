# Studio preview: design decisions (checkpoint 1)

What it is: the engineer's workspace of dotline, where a team makes AI workflows with an agent, tests, releases and watches them. Who reads it: an engineer or a workflow owner who opens a project and must know in five seconds **what state it is in, what blocks it, and what to press next**. Bar: a sales-page screenshot next to Microsoft Foundry, Windmill, LangSmith, Langfuse.

## Layout, from the plates
- **Shell = p05A (Foundry).** Top bar: mark, workspace switcher, project switcher (⇅), page name; at the right the truth badge `Interactive preview · sample data`, theme, help (Reset demo data sits here and asks first), the person. Left menu: Projects, the project's name, below it one quiet badge of what the project builds (Build Workflow blue, Build App purple; read, never pressed), then one menu for every project in named groups with fold chevrons: Overview, Workflow, Agent Playground · Knowledge · Testing · Delivery. “Beta” stands on Start New only. A page that belongs to no project (Projects, New project) has no menu: it stands in the middle of the window, the list at most 1440 px wide. Page head: back arrow, title with ⇅, one row of 3–4 visible actions.
- **Start New = the owner's two screens (29 Dec 2026).** Screen 1 asks what to build: two links, Build Workflow in the accent as the main way, Build App · Beta plain, and a quiet way back to Projects. Build App opens a page to read: what works, what is planned, the examples; nothing is made there. Build Workflow opens screen 2: back, the question, an optional name (840 px), the composer (1040 px, the only solid button inside it), the blank start. What has no other place is under the composer's plus: the sample Skill, Advanced options. A Skill that was read takes the composer's place. The mode and the workspace come from the address; the workspace is said once, read-only. The menu shows only Projects here; Start New itself is the button in the Projects header.
- **Overview (CP1-REFINE-2).** Head with Playground, Settings and More; one quiet line of facts (owner, role, version, agent, last activity). From 1200 px two columns. Left (70 %): one frame with the next action (the only accent ground and the only solid button) beside its blockers, or what it waits on, or for a live project its health, and the readiness strip of seven stations under both; then numbers only from rows (tests by version, run health, latency, cost, 2 × 2, 7 / 30 days) or, for a draft, "Evidence still missing"; then Recent activity, five lines. Right (30 %, at least 320 px): Goal, three lines and More, with Edit; the workflow top to bottom (`ui/vflow.js`): one spine, a row per step, a branch indented with its condition beside the line, groups from the fixture (loop, phase) that fold to one row with their worst state; Open canvas is the one door to the canvas. Narrower: one column in the order next action, blockers, readiness, goal, workflow, numbers, activity.
- **Projects (refined).** Needs attention on top (at most three, each with its one button), a row of chips by state that is the filter, the table with the last recorded test and the next action per row (no readiness score), sorted by urgency.
- **Say it once.** A fact stands in one place in words; elsewhere it is a sign (the graph's warning, a station's colour) or words on hover and focus. Charts are quieter than the decision: passed bars in a light blue, failures red.

```
┌ menu ┬ ← Video Wording Cleanup ▾ [Blocked]                 [Ask agent] [Settings]    [⋯] ┤
│      │ Owner · My role · Version · Agent · Last activity                                     │
│      │ ┌ Next action (accent) ─────────┬ Blockers 2 ─────────┐ ┌ Goal ─────────── Edit ┐     │
│      │ ├ Readiness 2 of 7  ✓ ✓ ⊘ ⊘ ○ ○ ○ ────────────────────┤ ├ Workflow ── Open canvas ┤    │
│      │ ┌ Numbers 2 × 2 / Evidence still missing ─────────────┐ │ ▾ Prepare 6 · 2 blocked │    │
│      │ ┌ Recent activity ────────────────────────────────────┐ │ ▸ … one row per step    │    │
└──────┴──────────────────────────────────────────── evidence panel slides in → ──────────────┘
```
Left aligned everywhere; the start page alone is centred, as in 03B.

## Tokens (`app.css`)
| role | light | dark |
|---|---|---|
| ground (app, menu) | `#f3f4f6` | `#111316` |
| surface (one level of panels) | `#ffffff` | `#1a1d21` |
| line / field edge | `#e2e5e9` / `#c3c8cf` | `#2b2f35` / `#4a5059` |
| ink / second / third | `#1b1e22` / `#454b54` / `#666d77` | `#e6e9ed` / `#c3c8cf` / `#9ba2ac` |
| accent (copied from dotline) | `#2355b8`, soft `#e9effb` | `#82abf6`, soft `#1d2940` |
| good / bad / wait | `#1f7a45` / `#b3361f` / `#8a5d00` | `#6cc58a` / `#f08a75` / `#e0b04a` |

- Type: the system face with Thai (`-apple-system`, `Sukhumvit Set`, `Segoe UI`, `Noto Sans Thai`); no web font, the page may not call outside. Scale 12 · 13 · 14 (body) · 16 (panel heads, all 600) · 20 (the next action) · 22 (page title) · 40 with a line of 18 under it (Start New alone); nothing under 12, at most three sizes on one panel. Weights 400 and 600 only. Numbers tabular.
- Radius by rank, not one radius: panels 10, fields and buttons 6, chips, tags and badges a pill (4 inside the canvas), avatars round.
- Depth: panels are flat with a 1 px line on the ground; only what floats (evidence panel, switcher, menus, dialogs) casts a shadow.
- Icons: one 24-grid line set, 1.6 stroke, drawn here; a word always stands beside an icon except in the folded menu, where the word is the tooltip.
- Motion: 160 ms for the evidence panel and menus, nothing that moves on its own; `prefers-reduced-motion` makes it instant.

## Principles
1. **The next action is the loudest thing on the page**, the one place with the accent ground. Everything else is ink on white.
2. **State = icon + word + colour**, never colour alone and never a coloured strip on a card.
3. **Every status is a door.** A readiness line, an evidence line, an activity line, a graph step: each opens its evidence in the panel at the right, and the address changes so Back closes it.
4. **No number without its rows.** Counts are computed from fixture rows; made-up results carry `Sample`, made-up agent words `Simulated`.
5. **What is planned is said, not faked.** It stands in its place with a neutral Coming Soon badge, `aria-disabled`, not a link and not in the tab order, with a short tooltip. No page is empty and no text shows a checkpoint number. When only planned things are left, the next action says so and has no button.
6. **One level of panels.** No box in a box: inside a panel, rows are divided by lines, not by more boxes.

## The name and the logo
dotline, lower case. The logo stands in `ui/brand/` alone (brand.css draws the files as masks in black on light, white on dark): line and word in the top bar, the lockup on Setup, Login and Help, `mark.svg` as the icon of the page.

## Self-check against the rejected looks
One gradient, in three places and no other (see Gate v3). No glow, sparkles, pill clouds, all-caps eyebrows, monospace labels, arrows appended to buttons, empty cards, rows of zeros, pages of grey explanation, functions folded away. Dense where data is (tables, graph), with room around it.

## Gate v3: one set of parts (after Vercel Geist)
- **The gradient** `--ai-grad`, blue to purple, stands in exactly three places: the Beta badge, the agent's button, “+ Start New”. The agent's button (`aiBtn`) is solid once on a page; elsewhere it is a plain button with its icon in the accent. The canvas's dotted ground is a pattern, not this gradient.
- **Badge** (`betaTag`, `soonTag`): a pill, 12/500, 20 px high. Coming Soon is grey. State chips keep their icon, word and colour.
- **Buttons**: one solid button per view for the next step; `soonBtn` for a press that is planned. **Fields, tabs, rows** use the same line, radius and focus ring everywhere.
- **Contrast**: text at least 4.5 : 1 in light and dark, both ends of the gradient included.
- **Names**: Demo Workspace, Demo Workspace B, Demo User. Say workspace, not company. Ids in addresses and data stay.
- **Projects** are archived and restored (row menu, Settings, the Archived filter). Only an archived one can be deleted permanently, by its owner: one calm dialog says what goes in the server's numbers, what stays, and that it cannot be undone; the red button stays off until the project's name is typed.

## Workflow canvas (checkpoint 3)
- **Layout = p13B.** The canvas fills the page on a dotted ground. Add floats at the left and folds; zoom, 100 %, fit and Tidy at the bottom left; the map at the bottom right only while part of the graph is out of sight; the inspector beside the canvas from 1200 px (over it below), only while something is chosen. Head: back, project name, the problems (“4 lack something”, the Overview's words), Find a step | undo, redo, the last changes, the draft's state and its count of changes, Ask agent, **Run sample** (the one solid button). Below 1700 px the palette and the inspector do not stand open together unless a plus asked for the palette. At 390 the same steps are the Overview's ordered list, with the same inspector.
- **Layout of the graph** (`workflow/layout.js`): left to right in columns by the order steps run; a Condition's default path stays on the main line and its named paths drop to lanes below; long lines bend only in the gaps between columns; a For each is a frame with its steps inside, collecting at its right edge (the merge is drawn there); phases are quiet frames. When the flow is too wide it wraps into rows at the edge of a phase, never by shrinking the type. Top to bottom is one press in Tidy (remembered), turning into columns at phase edges. Steps a person placed keep their place until Tidy.
- **A step** is as large as what it carries: type word and icon, state chip, the full name (two lines at most), one line of what matters for its type (file, tool and version, who approves, the agent, what it reads); a Condition lists its paths with their condition; after a sample run, `Sample`, the count, the time and a small table. Below 60 % zoom only icon, name and a problem chip, larger.
- **State words** are the Overview's: File missing, Tool not registered, Input not connected, Goes through nothing, No limit; then the run's: Running, Done, Failed, Not taken, Not run, Out of date.
- **Every edit is one store action** that keeps the graph before and after (undo and redo exact, also after a reload); a structural edit writes one activity line; moves and Tidy write none. What may join what (`workflow/graph.js canConnect`): types, no circle outside a For each, nothing into a start, nothing out of an output, never into another loop's steps. A refusal is said where the line was let go.

## Testing & evaluation (checkpoint 4)
- **Layout = addendum page 4.** One surface, three columns divided by lines: runs, the trace of the chosen run, what it means. Tabs Runs, Cases, Compare, Evaluators above. Below 760 px one column: the verdict first.
- **The verdict comes first and says on what.** Pass, Fail, Blocked or N/A, “on sample evidence”, one sentence why, what is missing, then the one next press. Four voices stay apart: client, exact checks, AI judge, person. Only a critical exact check and a person decide; the judge is not counted.
- **Evidence is a line per step**; what lacks is open, what is whole folds into one line. The same list serves the test session and Runs.
- **A run shows what it was pinned to**, never today's versions. A resource opened from a run says so when the draft has moved on.
- **Preview control** (dashed) is the only place where the preview plays a part: a client, a reviewer, a tool that is not registered. What it played is written on the run.
