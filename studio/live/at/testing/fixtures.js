// The live app has nothing made up: this stands where the preview keeps its made-up data, under the same names and empty. The clients and the tools of a test session are the product's own words, not data.
export const cases = {}, fileSets = {}, media = {}, proposals = [], evaluatorSeeds = () => [], SCENARIOS = [];
export const clients = {
  'claude-code': { id: 'claude-code', name: 'Claude Code', file: '.mcp.json', info: { name: 'claude-code', version: '' } },
  codex: { id: 'codex', name: 'Codex CLI', file: '~/.codex/config.toml', info: { name: 'codex-cli', version: '' } },
};
export const PROTOCOL = '2025-11-25';
// the tools of a test session, as the client would find them
export const mcpTools = [
  { name: 'get_test', about: 'The pinned draft, the case and the files of this test.', input: { run_id: 'string' }, output: { revision: 'string', case: 'object', files: 'file[]', steps: 'step[]' } },
  { name: 'report_capabilities', about: 'Says which of the capabilities the draft asks for the client has. Its word, not evidence.', input: { run_id: 'string', capabilities: 'object[]' }, output: { noted: 'number' } },
  { name: 'get_step', about: 'One step: its instructions, and its Skill and Brain at the pinned versions.', input: { run_id: 'string', step: 'string' }, output: { purpose: 'string', references: 'string[]', evidence: 'string[]' } },
  { name: 'run_step', about: 'Has dotline do one of its own steps.', input: { run_id: 'string', step: 'string', input_ref: 'string' }, output: { output_ref: 'string', evidence: 'string[]' } },
  { name: 'submit_evidence', about: 'Hands back one piece of evidence of a step.', input: { run_id: 'string', revision: 'string', step: 'string', evidence: 'string', ref: 'string', hash: 'string' }, output: { accepted: 'boolean', reason: 'string?' } },
  { name: 'finish_test', about: 'Says the client is done; answers with what still lacks.', input: { run_id: 'string' }, output: { received: 'number', missing: 'string[]' } },
];
