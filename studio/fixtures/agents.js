// The agent packages a project may talk with in the Agent Playground, as they come from Agent Lab, with every version.
// state: approved (may be chosen) · candidate (seen, cannot be chosen; reason says why). Times like 'd-9' are resolved at seed time.
// Models and prices are samples written for the preview: no model is called and no bill is real.

export const MODELS = {
  'architect-l': { id: 'architect-l', name: 'architect-model-l (sample)', inPerMTok: 3, outPerMTok: 15, window: 200_000 },
  'builder-m': { id: 'builder-m', name: 'builder-model-m (sample)', inPerMTok: 1, outPerMTok: 5, window: 128_000 },
  'judge-s': { id: 'judge-s', name: 'judge-model-s (sample)', inPerMTok: 0.25, outPerMTok: 1.25, window: 64_000 },
};
export const costOf = (model, tokensIn, tokensOut) => {
  const m = MODELS[model];
  return Math.round(((tokensIn * m.inPerMTok + tokensOut * m.outPerMTok) / 1e6) * 1e6) / 1e6;
};

// what each tool lets the agent do; a version lists the ones it may use
export const AGENT_TOOLS = {
  read_project: { name: 'Read project', what: 'Reads the draft workflow, the goal, the files and notes ticked in Context. Read only.' },
  read_facts: { name: 'Read project facts', what: 'Reads the facts kept from earlier messages of this project’s threads (never of another project).' },
  read_runs: { name: 'Read runs', what: 'Reads run rows and test rounds of this project. Read only.' },
  propose_change: { name: 'Propose a change', what: 'Writes a change to the draft as a diff. Nothing changes until a person presses Apply.' },
  start_tool_builder: { name: 'Start Tool Builder', what: 'Starts Tool Builder as a subagent to write a tool: spec, code and unit tests in a sandbox.' },
  run_unit_test: { name: 'Run unit test', what: 'Runs the unit tests of a tool candidate in the sandbox. In the preview the output is a fixture.' },
  write_tool_files: { name: 'Write tool files', what: 'Writes the spec, code and tests of one tool candidate inside its sandbox folder.' },
  judge_case: { name: 'Judge a case', what: 'Scores one answer against its expected answer and says why.' },
};

export const TOOL_LINE = '- When a step needs a tool that is not registered, you may start Tool Builder; its tool stays a candidate until a reviewer approves it.';
export const CLIENT_LINE = '- The person’s client (Claude Code or Codex) does the work. When a step needs something special, write what the client must be able to do and the evidence that proves it.';
const ARCH_INSTR = (v) => `You are Workflow Architect ${v}, the agent of a dotline project.

You help the engineer understand, change and test the draft workflow of this one project.
- Read only what the thread's context gives you. Say when something you need is not in it.
- Never change the draft yourself: propose a change as a diff; a person presses Apply.
${TOOL_LINE}
- Name the source of every fact you use: a file, a note, or an earlier message.
- Ask back when the answer depends on a choice only the person can make.
- Stay inside the run budget; stop and say so when it is reached.`;

export const agentLib = {
  architect: {
    id: 'architect', name: 'Workflow Architect', from: 'Agent Lab', role: 'Plans, explains and changes the draft workflow of a project.',
    versions: [
      {
        v: '3.3', state: 'candidate', model: 'architect-l', instructions: ARCH_INSTR('3.3'),
        skills: ['workflow-patterns', 'tool-spec-writing'], tools: ['read_project', 'read_facts', 'read_runs', 'propose_change', 'start_tool_builder'],
        budget: { tokens: 40_000, usd: 0.5, toolCalls: 12 },
        reason: 'Not approved: Kanya Srisuk is still reviewing it in Agent Lab (2 of 14 evaluation cases fail on tool specs). It can be chosen once it is approved.',
        madeAt: 'd-1',
      },
      {
        v: '3.2', state: 'approved', inUse: true, model: 'architect-l', instructions: ARCH_INSTR('3.2'),
        skills: ['workflow-patterns', 'tool-spec-writing'], tools: ['read_project', 'read_facts', 'read_runs', 'propose_change', 'start_tool_builder'],
        budget: { tokens: 40_000, usd: 0.5, toolCalls: 12 }, approvedBy: 'kanya', approvedAt: 'd-9',
      },
      {
        v: '3.1', state: 'approved', model: 'architect-l', instructions: ARCH_INSTR('3.1'),
        skills: ['workflow-patterns'], tools: ['read_project', 'read_runs', 'propose_change'],
        budget: { tokens: 30_000, usd: 0.4, toolCalls: 8 }, approvedBy: 'kanya', approvedAt: 'd-34',
      },
    ],
  },
  toolbuilder: {
    id: 'toolbuilder', name: 'Tool Builder', from: 'Agent Lab', role: 'Writes one tool: its spec, code and unit tests, in a sandbox. Started by Workflow Architect.',
    versions: [
      {
        v: '1.4', state: 'approved', inUse: true, model: 'builder-m',
        instructions: 'You are Tool Builder 1.4. Write one tool from the brief you are given: a ToolSpec (inputs, outputs, permissions), the code, and unit tests that cover every rule of the brief. Run the tests in the sandbox. Never register the tool: hand it back for a person to approve.',
        skills: ['tool-spec-writing', 'python-sandbox'], tools: ['write_tool_files', 'run_unit_test'],
        budget: { tokens: 24_000, usd: 0.2, toolCalls: 10 }, approvedBy: 'kanya', approvedAt: 'd-16',
      },
    ],
  },
  evaluator: {
    id: 'evaluator', name: 'Test Evaluator', from: 'Agent Lab', role: 'Judges answers against expected answers and explains each score.',
    versions: [
      {
        v: '2.0', state: 'approved', inUse: true, model: 'judge-s',
        instructions: 'You are Test Evaluator 2.0. For each case, compare the answer with the expected answer, give pass or fail with one sentence of reason, and never change the case.',
        skills: ['grading-rubrics'], tools: ['read_runs', 'judge_case'],
        budget: { tokens: 16_000, usd: 0.05, toolCalls: 20 }, approvedBy: 'arisa', approvedAt: 'd-27',
      },
    ],
  },
};

// the skills an agent version carries; Setup opens each to this text
export const agentSkills = {
  'workflow-patterns': { name: 'workflow-patterns', version: '2.3', text: `# Workflow patterns

How to shape a workflow so a person can follow and test it.
- One step does one thing; its name says the thing ("Build cut list", not "Process").
- A loop names what it repeats over, its limit and its exit.
- A branch names every condition and has a default.
- A step that needs a person is a human step with who and what they decide.
- Prefer a code step over a new tool when the logic is small and used by one workflow only.
- Every file a step reads is a file slot of the project, so readiness can see it.` },
  'tool-spec-writing': { name: 'tool-spec-writing', version: '1.1', text: `# Writing a ToolSpec

A ToolSpec says what a tool takes, gives back and may touch.
- inputs and outputs with types; required or with a default
- permissions: network, files, time limit
- one unit test per rule of the brief, and one for each edge (touching, empty list)
- the tool is a candidate until a reviewer approves it in Tool Builder` },
  'python-sandbox': { name: 'python-sandbox', version: '1.0', text: `# Python sandbox

Code runs in a sandbox with Python 3.12 and the standard library only.
No network. Files only inside the tool's folder. 2 s per test by default.` },
  'grading-rubrics': { name: 'grading-rubrics', version: '1.2', text: `# Grading rubrics

Pass only when the answer meets every rule of the case. Say which rule failed in one sentence. A missing answer is a fail, never a skip.` },
};
