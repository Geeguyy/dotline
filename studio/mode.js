// What a project builds, and what follows from it. Every page asks here; none tests a project's name or keeps a rule of its own.
// workflow: Touchstone writes and checks the specification, the person's client (Claude Code or Codex) does the work, Touchstone judges
// what comes back. app: Touchstone would run the steps itself, with registered tools (Beta).
export const MODES = {
  workflow: {
    id: 'workflow', beta: false,
    executors: ['external', 'touchstone', 'person'],
    palette: [['input', ['input', 'file']], ['agent', ['agent']], ['capability', ['capability']], ['check', ['check']], ['branch', ['branch']], ['loop', ['loop']], ['human', ['human']], ['output', ['output']]],
    contract: true, // a step says its evidence, its capability and what happens when either lacks
    tools: false, // registered tools, Ask for a tool, Tool Builder
    tests: ['manual-mcp', 'simulated'], // the first is chosen
    planned: [],
  },
  app: {
    id: 'app', beta: true,
    executors: ['touchstone', 'external', 'runtime-ai', 'person'],
    palette: [['input', ['input', 'file']], ['agent', ['agent']], ['code', ['code']], ['tool', 'tools'], ['branch', ['branch']], ['loop', ['loop']], ['human', ['human']], ['output', ['output']]],
    contract: false, tools: true,
    tests: ['simulated'],
    planned: ['internal'], // stands in Run test as not in this preview
  },
};
export const DEFAULT_MODE = 'workflow';
export const modeId = (p) => (MODES[p?.mode] ? p.mode : DEFAULT_MODE);
export const modeOf = (p) => MODES[modeId(p)];
