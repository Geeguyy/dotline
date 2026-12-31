// The live check of a draft. On the server the preview's own rules (purpose, source, evidence, paths, approver, loops) read the draft as it is kept, and what the server found itself (architect/change.ts blockers)
// stands beside them, a thing said once: workflow/lacks.js makes the one list of it. On the page the same checks hold the rows of that list and nothing of their own, so no page can count anything else.
const NAMED = {
  // what the server says of a step, an output or a tool that a row names already: that row stays, since it has the control that mends it
  unbound: (x, i) => i.kind === 'unbound' && i.node === x.node, 'output-unsourced': (x, i) => i.kind === 'unbound' && i.node === x.node,
  'outputs-undeclared': (x, i) => i.kind === 'noOutput', 'incomplete-workflow': (x, i) => i.kind === 'noOutput',
};
for (const code of ['tool-wanted', 'missing-tool-definition', 'unknown-tool', 'tool-spec-refused']) NAMED[code] = (x, i) => ['tool', 'toolMissing', 'toolNoSpec'].includes(i.kind) && i.node === x.node;
export function serverCheck(d, p, design, ready) {
  const all = [...design, ...ready];
  if (p.live.lacks) for (const c of all) c.items = p.live.lacks.filter((r) => r.check === c.id);
  else if (d.graphs[p.graph].nodes.length) {
    const rows = all.flatMap((c) => c.items), inputs = design.find((c) => c.id === 'inputs') ?? design[0], can = ready.find((c) => c.id === 'capabilities');
    inputs.items = [...inputs.items, ...p.live.found.filter((x) => !rows.some((i) => NAMED[x.code]?.(x, i))).map((x) => ({ kind: 'live', code: x.code, field: x.field, person: x.person, node: x.node, text: x.text }))];
    if (can) can.items = [{ kind: 'client', node: null, soft: true, text: 'No AI client is connected, so Claude Code or Codex cannot run this workflow yet. Run test works here without one.' }]; // not connected is said, and never that it is right
  }
  for (const c of all) c.ok = !c.items.some((i) => !i.soft);
}
