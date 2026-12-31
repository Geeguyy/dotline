<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/dotline-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/dotline-logo-light.png">
    <img src="assets/dotline-logo-light.png" alt="dotline logo" width="300">
  </picture>
  <h2>Define how AI works.</h2>
  <p>Turn one-off AI tasks into repeatable, testable workflows.<br/>
  Build, version and improve them with the AI you already use.</p>
  <p>
    <img alt="Local self-hosted" src="https://img.shields.io/badge/deployment-local%20self--hosted-475569" />
    <img alt="Bring your own AI" src="https://img.shields.io/badge/AI-bring%20your%20own-64748b" />
    <img alt="Model Context Protocol" src="https://img.shields.io/badge/integration-MCP-475569" />
  </p>
  <a href="#core-features">Features</a> ·
  <a href="#connect-your-own-ai">MCP</a> ·
  <a href="#testing-and-evaluation">Evaluation</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#getting-started">Getting started</a>
</div>

<br/>

## Product introduction

https://github.com/user-attachments/assets/99914566-b8df-448e-971c-7a87b3b3eebc

**dotline is an AI workflow engineering platform. Define how AI should work, and verify that it does.**

Turn tasks into reusable workflows, equip them with your team's knowledge, and run them with your own AI. Track every version, test the results, and improve with evidence, not guesswork.

## How it works

1. **Define** what the workflow should accomplish. Start with a requirement, an existing skill or a blank canvas.
2. **Build** the workflow manually, with the built-in agent or through a connected AI client.
3. **Validate** expected behavior with test cases, checks and human review.
4. **Version** your workflow and compare its performance over time.
5. **Improve** using run evidence and feedback, while keeping changes reviewable.

## Core features

### Workflow Studio

Build structured workflows with explicit inputs, outputs, steps, dependencies and decision points. Inspect and edit individual instructions, connect nodes, validate the graph and save versions independently of the working draft.

| Projects | Project overview |
| :--- | :--- |
| ![Projects workspace](assets/projects-final.jpg) | ![Workflow map, recent activity, and next actions](assets/overview-final.jpg) |

![Workflow canvas with inputs, agent steps, checks, human approval and outputs](assets/workflow-final.jpg)

### Agent Playground

Talk to an agent in natural language. Ask about a node, request an explanation, or propose a change to your workflow. The agent can use the selected project's context and versioned instructions; changes to existing drafts require explicit approval.

![Natural-language conversation, applied node change, and real AI run details](assets/agent-applied-final.jpg)

<sub>A real agent, running on Claude Code, answered a contextual question, then changed exactly one workflow step after review and Apply.</sub>

<details>
<summary>Review the agent’s proposal before applying</summary>

![Pending agent proposal with Apply and Decline](assets/agent-proposal-final.jpg)

</details>

### Project Brain, Skills & Resources

**Project Brain** captures decisions, domain rules, constraints and notes. Link knowledge to workflow steps, inspect relationships and reference approved versions.

**Skills & Resources** manages Markdown skills and supporting files. Associate approved skill versions with the steps that use them.

| Project Brain | Linked knowledge graph |
| :--- | :--- |
| ![Approved project notes with linked context and versions](assets/brain-notes-final.jpg) | ![Project Brain graph showing linked notes and workflow steps](assets/brain-graph-final.jpg) |

<details>
<summary>Inspect a versioned Markdown skill</summary>

![Approved reusable skill with inputs, rules, steps and output](assets/skill-detail-final.jpg)

</details>

## Connect your own AI

Work inside dotline or keep using Claude Code and Codex. MCP gives connected AI clients scoped access to the workflows they are authorized to work with.

![Adding an MCP connection: the client, what it may do and in which projects](assets/mcp-final.jpg)

| Capability | Engineering MCP | Execution MCP |
| :--- | :--- | :--- |
| Purpose | Author, inspect and improve workflows | Work through a scoped workflow execution |
| Scope | Authorized projects, drafts, versions and test evidence | A pinned draft execution session and its required inputs |
| Operations | Read, create a workflow, propose changes, validate, save or restore versions, run supported tests | Read assigned steps, submit results and evidence, check execution state |
| Human control | Review and apply changes in dotline | Human decisions remain separate from submitted results |

Ask a connected AI to build or modify a workflow, run supported tests, and save a version. Changes to an existing draft remain reviewable before Apply.



<details>
<summary>External workflow execution sessions</summary>

Run supported workflow steps through a temporary, scoped connection to your AI client. The client uses its own capabilities while dotline retains the workflow contract and submitted evidence. Human decisions remain separate from the client’s results.

![Scoped external session ready for human approval](assets/approval-light.png)

<sub>Scripted MCP client demonstration; the human approval remains pending.</sub>

</details>

## Testing and evaluation

Define the result you expect, then evaluate what happened.

- **Test cases:** provide inputs, expected outcomes and validation criteria.
- **Code checks:** verify deterministic rules such as length, required fields and exact values.
- **AI evaluation:** assess semantic requirements where deterministic rules are insufficient.
- **Human review:** preserve approval boundaries where a decision requires judgment.

| Test cases | Criterion-level evaluation |
| :--- | :--- |
| ![Expected versus actual results](assets/testing-final.jpg) | ![Evaluation criteria, expected behavior and verdicts](assets/evaluation-final.jpg) |

### Workflow version control

Save a workflow revision as a version, inspect its changes, and compare the outcomes of different versions against comparable cases. View historical workflow snapshots without replacing the current draft.

![V2 and V3 evaluation comparison with the same cases and criteria](assets/version-compare-final.jpg)

<details>
<summary>Inspect a saved workflow version</summary>

![Saved V3 workflow and its one difference from V2](assets/version-history-final.jpg)

</details>

V3 is the change the agent made in the playground: one step, **Check the review**, now stops the run when the policy does not cover a request, instead of going on to draft a reply. The same 11 cases pass in both versions with real AI, and the round went from 30 AI calls and 84,406 tokens to 26 calls and 72,446 tokens. This is evidence for these 11 cases, not a claim about every request.

## Run trace and observability

Understand what happened in a run: the workflow version, source, executed steps, inputs, outputs, verdicts, elapsed time and recorded usage. Follow a failed case to its relevant step and use the evidence to guide the next change.

![Project-level token usage, AI calls, run history and workflow versions](assets/runs-final.jpg)

<details>
<summary>Inspect execution evidence and failure diagnosis</summary>

![Real AI run trace: the review check stops a request that the policy does not cover, with the model, tokens and elapsed time](assets/run-trace-final.jpg)

![Real AI run of V3 that passed all 11 cases, with the result and time of each step](assets/run-pass-final.jpg)

</details>

## Agent lifecycle

### Platform Admin

Manage authorized AI providers, installed agent versions and the active agent configuration. An agent combines model selection, instructions, scoped context, available tools and the application harness.

![Agent Map with active set and reviewable configuration](assets/agent-map.png)

### Agent Lab

An optional research companion for developing agent configurations, comparing candidates and collecting evaluation evidence. Versioned packages can be synchronized through an authenticated REST API, reviewed and explicitly activated. Synchronization does not silently replace the active set.

<details>
<summary>Agent registry integration</summary>

![Agent registry connection](assets/lab-connection-light.png)

</details>

## Architecture

```mermaid
flowchart LR
    U["Workflow engineer"] --> S["Engineering workspace"]
    C["External AI client"] <-->|"MCP"| M["Scoped MCP tools"]
    subgraph D["dotline"]
        S --> H["Agent harness"]
        P["Platform Admin"] -->|Version selection| A["AI agent layer"]
        A -->|Roles and instructions| H
        B["Brain and skills"] --> H
        H -->|Validated proposal| S
        S -->|Reviewed changes| W["Workflow versions"]
        M --> W
        B --> W
        W --> R["Workflow runtime"]
        M --> R
        R --> E["Testing and evaluation"]
        E --> T["Run evidence"]
        H --> T
        W --> DB["Local persistence"]
        T --> DB
    end
    H <-->|Authorized model invocation| AI["AI model providers"]
    L["Agent Lab"] -->|Versioned packages / REST API| P
```

| Layer | Responsibility |
| :--- | :--- |
| Engineering workspace | Workflow design, contextual conversation, project knowledge and review |
| AI agent layer | Task-specific AI agents with versioned roles, instructions and capabilities for workflow design, evaluation and knowledge management |
| Agent harness | Provides scoped context and tools, invokes the selected model, validates responses and manages bounded repair |
| AI model layer | Provides language understanding, reasoning and generation through authorized model providers |
| Workflow runtime | Supported step execution, data mapping, state and human decision boundaries |
| Evaluation | Expected outcomes, deterministic and semantic checks, version comparisons |
| MCP | Project-scoped engineering tools and temporary external execution sessions |
| Persistence | Local SQLite and project files; separate application code and user data |

### Technology

| Layer | Stack |
| :--- | :--- |
| Frontend | JavaScript, HTML, CSS |
| Backend | TypeScript, Node.js |
| Storage | SQLite, local project files |
| AI agents | Versioned agent configurations with task-specific instructions |
| AI models | User-authorized model access through Claude Code and Codex |
| Agent harness | Structured context, tool boundaries, response validation and repair |
| Integration | Model Context Protocol (MCP), REST API |
| Quality | Unit, contract, integration and browser checks |

## Getting started

dotline runs as a local self-hosted web application on your own computer. It has been tested on macOS; Windows and Linux have not been tried yet.

### Requirements

- macOS
- [Node.js](https://nodejs.org) 26 or later (check with `node --version`)
- Git
- Optional, to use AI: [Claude Code](https://code.claude.com/docs/en/setup) or [Codex](https://developers.openai.com/codex/cli), signed in with your own subscription. One of the two is enough, and you can connect it later.

### Option 1: Manual install

Clone into a folder named `dotline-app`, as below. dotline keeps its data in `~/dotline`, so the code must not be in a folder with that name. To keep the data somewhere else, choose a folder outside the repository with `DOTLINE_DATA_DIR`.

```bash
git clone https://github.com/Geeguyy/dotline.git dotline-app
cd dotline-app
npm ci
npm start
```

1. Open the address shown in the terminal (default: <http://127.0.0.1:8983>). A new install opens **Setup**.
2. The terminal also shows a `cat …/setup-secret.txt` command. Run it in a second terminal, copy the secret and paste it into the page. It works once.
3. Create your account with a password of at least 10 characters, then name your workspace. A forgotten password cannot be recovered, so keep it in a password manager.
4. Connect Claude Code or Codex, or press **Skip for now**.
5. Press **Switch to Engineering**, then **New project**.

Stop dotline with `Ctrl+C`. Run `npm start` to open it again with your work intact.

If port 8983 is taken, choose another one:

```bash
DOTLINE_PORT=9000 npm start
```

### Option 2: Install with an AI agent

Open Claude Code or Codex in the folder where you want dotline, and paste:

```text
Clone https://github.com/Geeguyy/dotline.git into a new folder named dotline-app (not dotline: ~/dotline is where the app keeps its data), read AGENTS.md in it, and install dotline on this computer by following its "Install dotline" section. Ask me before installing any other program. Stop when Setup is open, and let me enter the setup secret and create my account myself.
```

The agent installs and starts dotline. You enter the setup secret, create the account and connect your AI yourself.

<details>
<summary>First-run setup and sign in</summary>

| Create account | Connect your own AI |
| :--- | :--- |
| ![First-run account setup](assets/first-setup.png) | ![AI connection during setup](assets/setup-connect.png) |

</details>

### Connect your own AI via MCP

- To work on workflows with your own Claude Code or Codex, open **Connect AI**, choose your client and permissions, and follow the connection command in the app. The AI can propose changes; you review and apply them.
- To test a draft externally, open **Testing & evaluation**, choose **Run with your AI**, and follow the temporary session instructions. End the session when finished. MCP does not require an in-app AI connection.

### Your data

By default, your data is kept outside this repository, in `~/dotline` (`Data` and `Projects`). The terminal shows the actual data and project locations. If you set `DOTLINE_DATA_DIR`, the separate folder holds both data and projects unless you configure a different projects location. To back it up, stop dotline and copy the whole folder. It contains your sign-ins, so store the copy securely.

### Scope

- Local, single-owner workspace.
- Supported native workflow steps and scoped external draft execution.
- A real job sent over MCP, outside a test session, can pause for human approval, but there is no page to approve it yet. Approvals inside test runs work.
- Production releases, multi-user delivery, arbitrary file-based execution and the full condition/loop runtime are not available yet.

## License

Copyright (c) 2026 Krittapas Submanee. All rights reserved.

Shared for review and evaluation only. See [LICENSE](LICENSE) for the full terms.

---

<div align="center"><strong>dotline</strong> · Define how AI works.</div>
