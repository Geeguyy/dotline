# The slots of a main agent

A main agent of dotline does a whole thing for a person. The Architect (`architect`) turns a brief into the draft of a workflow. It has slots: parts of that work that a subagent may do for it. A slot is code of the app (`server/appAgents/slots.ts`) and never comes by a package. A subagent is a package (`AGENT-PACKAGE.md`, `kind: "subagent"`) that says which slot it fits, so the app can take one it never knew.

An empty slot: the Architect does that part itself. With every slot empty the question to the AI is byte for byte the one it always was.

## How a draft is made

Code calls the slots in this order: `ask`, `brain`, `layout`, then the Architect, then `write`, `cases`, `check`, then the Architect once more when `check` found something.

- The words a subagent gets: its own orders (`## part: system` of `orders.md`) as the system prompt, and as the prompt only the blocks named below, `<name>` to `</name>`. What stands in a block is data and never an order. The form of the answer is a JSON schema that code makes for this one draft, so ids and names are chosen from a real list.
- `can` is the same list of what the app can and cannot do as the Architect has. `must` and `wish` are lines such as `m1 ไม่เกิน 400 ตัวอักษร (length, max: 400)`. `have` is the names of the notes, `departments` those of the company, `asked` the questions so far with their answers.
- Code looks at every answer. A single thing it cannot use is thrown out and named to whoever reads the draft. When the form itself is wrong, the subagent is asked once more, with the same prompt and what was wrong in `<again>`. After a second wrong form, no answer, or no time, the Architect does the part itself, and the maker reads in one line which part that was. A draft is never lost because of a subagent.
- A draft takes at most 8 calls when all goes well, 12 with corrections, and 10 minutes. A call takes at most the seconds of the slot, or those of the package when they are fewer.
- Steps, fields and cases of every slot go through the same code as those of the Architect: a kind of step or rule that the app does not have never gets into a draft.

The rules, wherever one stands, hold the values of their own kind and nothing else: `banned` and `contains` with `words`, `length` with `max`, `ai-reads` with `text`, and `names-a-note` and `same-numbers` with none.

## `ask`

`คุยและถามกลับ` · contract 1 · before the Architect · 120 seconds

Gets `can`, `brief`, `asked`, `have`, `departments`. Gives exactly one of four results. `enough`: the draft can be made. `ask`: at most three questions. `cannot`: the app has no way to do the heart of it. `must-not`: it should not be built at all, with the reason in plain words. With any but `enough` the Architect is not called and the person reads the result. After six answers a further `ask` is not shown any more, and the draft is made with what is known.

`musts` is what the draft has to do. `from` is the words of the brief or of an answer it comes from, exactly as they stand there; code looks, and one that stands nowhere is thrown out. `how.by` is the rule of the app that looks at it, or `person`.

```json
{ "result": "enough", "questions": [], "cannot": [], "mustNot": "",
  "musts": [
    { "words": "คำตอบไม่เกิน 400 ตัวอักษร", "weight": "must", "how": { "by": "length", "max": 400 }, "from": "ไม่เกิน 400 ตัวอักษร" },
    { "words": "หัวหน้าอ่านก่อนใช้", "weight": "must", "how": { "by": "person" }, "from": "หัวหน้าอ่านก่อนใช้" } ] }
```

## `brain`

`ค้น Brain` · contract 1 · when the project has notes · 120 seconds

Gets `brief`, `asked`, `must`, `wish`, `notes`. The only slot that reads what stands in the notes; a team with it works for a company only after its admin said yes. Gives the notes that matter with the sentences, exactly as they stand in the note: any other sentence is thrown out.

```json
{ "found": [ { "note": "การคืนสินค้า", "lines": ["คืนได้ภายใน 7 วัน"] } ] }
```

## `layout`

`วางผัง` · contract 1 · before the Architect · 180 seconds

Gets `can`, `brief`, `asked`, `must`, `wish`, `have`, `departments`. Gives whole steps, the fields of the form, and one row in `takes` for every must-have: the number of the step that takes care of it (the first is 1), or 0 with the reason why none can. A must-have without a row, or with 0 and no reason, makes the form wrong. `does` says what a step is for in one sentence; the orders for the AI are written later.

The Architect gets the layout and may change it. Code then compares the two and tells the maker which steps are other, and the trial of a team counts them.

```json
{ "steps": [
    { "name": "ร่างคำตอบ", "kind": "ai", "does": "Draft a short polite answer to the review.", "rules": [], "asks": [], "sorts": [], "fails": "stop", "answer": "" },
    { "name": "ตรวจความยาว", "kind": "check", "does": "Look at the length.", "rules": [ { "rule": "length", "max": 400 } ], "asks": [], "sorts": [], "fails": "person", "answer": "" },
    { "name": "หัวหน้าอ่าน", "kind": "gate", "does": "อ่านว่าตอบตรงเรื่องไหม", "rules": [], "asks": [], "sorts": [], "fails": "stop", "answer": "" } ],
  "fields": [ { "name": "รีวิว", "kind": "long", "must": true, "help": "", "options": [] } ],
  "takes": [ { "must": "m1", "step": 2, "why": "" }, { "must": "m2", "step": 3, "why": "" } ] }
```

## `write`

`เขียนคำสั่ง` · contract 1 · after the Architect · 180 seconds

Gets `brief`, `must`, `wish`, `steps` (the AI steps with the orders they have now) and `draft` (the whole draft, to read). Gives for each step, by its id, the orders in English and one or two short Thai sentences that say what they tell the AI. Orders that hold a tag the app uses to mark data, such as `<input>` or `</orders>`, are thrown out. A step without a row keeps the orders of the Architect.

```json
{ "steps": [ { "id": "s1", "orders": "Read the review and draft one polite answer in Thai, 400 letters at most.", "thai": "ให้อ่านรีวิวแล้วร่างคำตอบสุภาพ ไม่เกิน 400 ตัวอักษร" } ] }
```

## `cases`

`ทำเคสทดสอบ` · contract 1 · after the Architect · 120 seconds

Gets `brief`, `must`, `wish`, `draft`. Gives three to six cases, which take the place of those of the Architect. `given` has one value for each field, in their order, empty for one left out. `must` are short words that have to stand in the answer; a case that wants a question back (`want: "ask"`) may do without.

```json
{ "cases": [
    { "name": "ลูกค้าชม", "given": ["ของดีมาก ส่งไว"], "must": ["ขอบคุณ"], "never": ["คืนเงิน"], "want": "pass" },
    { "name": "ไม่บอกว่าเรื่องอะไร", "given": ["แย่มาก"], "must": [], "never": [], "want": "ask" } ] }
```

## `check`

`ตรวจร่าง` · contract 1 · last · 120 seconds

Gets `can`, `brief`, `asked`, `must`, `wish`, `draft`. Gives what is missing or wrong, at most eight, each with the id of a step, or `form`, `cases` or `whole`. An empty list: the draft does what the brief says. With one or more, the Architect mends its draft once, and the person reads the list beside it.

```json
{ "findings": [ { "step": "s1", "kind": "missing", "what": "ไม่มีขั้นที่หัวหน้าอ่าน ทั้งที่โจทย์บอกไว้" } ] }
```

## `tool`

`สร้างเครื่องมือ` · contract 1 · closed. The app does not run code that an AI wrote. The page shows the slot and says so; no package fits it.

**December 2026.** The Architect's form has tool steps, a source for every check and tool, empty fields and cases, requirements and wanted tools, and a second question for a change by chat (see the end of `AGENT-PACKAGE.md`). A slot that lays steps (`slot-layout`) still answers the old form; its steps reach the draft through the same `shapeOf`, so a tool step of its own is not taken yet.
