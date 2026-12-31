# Lab ↔ dotline: shared contract `agentlab.link/1`
Revision 1. In this document TS means dotline. Names that begin with `touchstone.` are identifiers of a file format, and the code reads them as they are.
Both repos keep a byte-for-byte copy in `docs/lab-link/` (CONTRACT.md, harness-files.json, regression.json, check-link.mjs). A test compares the sha256 of the copy with the one written in the test.

## 1. Who owns what
| Thing | Source of truth | The other side |
|---|---|---|
| A trained version of an agent, its evidence, its approval | Lab | dotline (TS) keeps an immutable copy after import |
| Code that runs an agent or a team (harness), forms of answers, graph validator | TS repo | Lab runs that same code from a pinned git snapshot. It never writes a second one |
| Version 1 of each app agent | TS repo `agents/<id>/v1` | Lab reads it from the snapshot |
| Which version works now | TS (`app_agent_sets`) | Lab is never told, and cannot change it |

## 2. Words
- **role**: a place in TS that needs an agent. `architect`, `judge` … for an app agent; `slot:ask`, `slot:layout` … for a slot of the Architect. The list comes from TS `agents/*/about.json` and `agents/map.json`; nobody types it again.
- **agent**: a trained thing with an id. The id may differ from the role it fills.
- **version**: a whole number. What was published under (agent, version) never changes. Another byte = another version.
- **contract number**: `about.json` `contract` of the role (or the number of the slot). It ties orders to the form of answer code reads.
- **harness digest**: sha256 over the lines `<sha256 of file>  <path>\n`, sorted by path, of the files in `harness-files.json` at one TS commit. Written in hex.

## 3. Package of one agent: `touchstone.agent/1`, one file `<agent>-v<n>.agent.json`
The format that exists already (TS `docs/AGENT-PACKAGE.md`, Lab `docs/agent-lab/EXPORT-FORMAT.md`). No second format is made. These fields are added; an old file without them is read as before:
| Field | Meaning | When it is missing |
|---|---|---|
| `role` | the role it was made for | no `kind`: `agent`; `kind: subagent`: `slot:<the one key of slots>` |
| `tools` | ids of tools the agent itself may call | `[]` |
| `permissions` | `{ "network": false, "files": "none", "tools": [] , "delegates_to": [] }` | everything denied |
| `io` | `{ "input": { "id", "sha256" }, "output": { "id", "sha256" } }`: the forms, named and hashed, never copied | unknown, a warning |
| `harness` | `{ "repo": "touchstone", "commit", "digest" }` the evidence was measured with | unknown, a warning |
Orders (`files[].text` with `files[].sha256`), `model`, `effort`, `limits`, `contract`, `base`, `changed`, `evidence` stay as they are.
Never in a package, a manifest, a log or a trace: a key, a token, a home folder path, an account, text of a customer.

## 4. Package of a team: `touchstone.team/1`, one file `<team>-v<n>.team.json`
`{ "format": "touchstone.team/1", "team", "version", "name", "changed", "harness": { "repo", "commit", "digest" }, "budget": { "calls", "seconds" }, "seats": [ … ], "evidence" }`
A seat: `{ "role", "agent", "version", "source": "lab", "package_sha256" }`, or `{ "role", "agent", "version": 1, "source": "code", "print" }`, or `{ "role", "empty": true }`. Order and routing are the harness's; a team file names no route of its own.

## 5. Integrity
`package_sha256` = sha256 of the exact bytes the artifact address serves. TS hashes what it received before parsing it, compares with the manifest, then checks each `files[].sha256`. Any difference: refused, nothing stored but the refusal.

## 6. REST, served by Lab under `/api/link/v1` (GET only; there is no write address)
Header `Authorization: Bearer <token>`. JSON in UTF-8. `ETag` with `If-None-Match` on catalog and artifact.
| Address | Scope | Gives |
|---|---|---|
| `/health` | any valid token | `{ contract: "agentlab.link/1", lab: { name, commit, instance }, time, scopes }` |
| `/catalog` | catalog:read | `{ contract, revision, time, items: [ { kind: "agent"|"team", id, role, name, does, versions: [Summary] } ] }`, every version, approved or not |
| `/{agents,teams}/<id>/versions/<n>` | catalog:read | Manifest |
| `/{agents,teams}/<id>/versions/<n>/evidence` | evidence:read | `{ runs: [ Evidence ] }` with each case |
| `/{agents,teams}/<id>/versions/<n>/artifact` | artifact:read | the bytes, header `X-Content-SHA256`. Only while approved |

**Summary** `{ version, status, changed, package_sha256|null, approval|null, evidence: { real, passed, of, model }|null, at }`; `status`: `draft | tested | approved | withdrawn`.
**Manifest** `{ contract, kind, id, role, version, name, status, changed, at, package: { format, bytes, sha256, href }|null, print, role_contract, model, effort, limits, tools, permissions, io, harness, base, seats (team only), evidence: [short], approval }`
**approval** `{ scope: "test"|"release", by, at, why, package_sha256 }`. It is a press by a person, tied to one hash. `test` = may be activated only in a TS started with `DOTLINE_LAB_LINK_ENV=test`. An AI or a script that approves for the walk uses scope `test` and says so in `by`.
**Evidence** `{ id, suite, suite_sha256, real, model, effort, harness_digest, passed, of, cases: [ { id, passed, why, trace } ], calls, tokens_in, tokens_out, ms, by, at }`. Simulated runs have `real: false`, are listed, and never count as a score.
**Errors** `{ error: { code, message, retryable } }`: 401 `unauthorized` · 403 `scope` · 404 `not_found` · 409 `not_approved` · 410 `withdrawn` · 406 `contract` (header `X-Link-Contract` asks for another) · 429 `busy` · 500 `internal`.

## 7. Connection
- Token: 32 random bytes made in Lab on a person's press, shown once, kept in Lab as a sha256 only, with name, scopes, created, last used, revoked. TS keeps it with `server/secrets.ts`; pages learn only that there is one.
- Loopback only: TS accepts `http://127.0.0.1:<port>` or `http://localhost:<port>`, follows no redirect, 10 s limit, 1 MB limit.
- States TS shows: `not_connected | connected | unauthorized | unreachable | contract_mismatch | bad_data`, with last try, last success and the reason in words. Data from an earlier success is marked with its time and never shown as current. A failed sync changes nothing that is installed or active.

## 8. Life of a version in TS
`available → staged → (in draft of the set) → active`, and `refused | withdrawn`. Import = download, hash, checks, shelf. Nothing becomes active by syncing or importing. Activation is the owner's existing press for the whole set; going back is the existing press.
| Refused | Warned, the person may go on |
|---|---|
| unknown `format`; hash differs; role unknown; contract number not accepted; a permission or tool the role does not grant; scope `test` outside a test environment (import yes, activate no); same (agent, version) with other bytes | harness digest differs from this app's; `base` differs; older contract that code still reads; measured on another model; no real evidence |
Withdrawn in Lab: TS says so beside the version, blocks new activation, and leaves a running one running until a person changes it.

## 9. Identity in every run
TS writes for each agent question, and Lab for each of its runs: `{ role, agent, version, print, package_sha256|null, contract, harness_digest, model, effort, evidence: live|recorded|simulated }`. This is what is compared across the two products. Wording is never compared.
Seam in TS: `identityOf(db, role)` exported by `server/appAgents/door.ts`. The set decides `role → (agent, version)`; every caller asks by role through `door.ts`.

## 10. AI calls
Claude through the official CLI on the subscription, as both apps do today. No API key, no paid fallback; when the way is closed the run stops and says why.
