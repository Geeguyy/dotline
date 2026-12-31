// The kinds of step a workflow graph may hold. The Overview draws them small; the workflow canvas edits the same graph.
// icon: a name in ui/icons.js · word: what a person reads beside the step
export const nodeTypes = {
  input: { word: 'Input', icon: 'input', does: 'Brings data into the workflow when it starts.' },
  file: { word: 'File input', icon: 'file', does: 'A file the workflow needs; it must be attached before the steps that read it can run.' },
  agent: { word: 'Agent step', icon: 'agent', does: 'The agent does this step with the instructions, skill and context of the project.' },
  code: { word: 'Code step', icon: 'code', does: 'Fixed code: the same input always gives the same output.' },
  tool: { word: 'Tool', icon: 'tool', does: 'Calls a registered tool by its id and version.' },
  capability: { word: 'External capability', icon: 'link', does: 'Something the client must be able to do with its own means, such as FFmpeg; dotline does not do it.' },
  check: { word: 'Validation', icon: 'approve', does: 'Checks what was handed in against the rules of the step: dotline checks the fixed rules, your AI the rules written in words.' },
  branch: { word: 'Condition', icon: 'branch', does: 'Sends each item down one named path.' },
  loop: { word: 'For each', icon: 'loop', does: 'Repeats the steps inside it for every item, within set limits.' },
  human: { word: 'Human approval', icon: 'person', does: 'Waits for a named person to approve before going on.' },
  output: { word: 'Output', icon: 'output', does: 'What the workflow hands back or delivers.' },
};
