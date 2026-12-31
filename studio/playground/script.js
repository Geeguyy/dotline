// The simulated agent of the Agent Playground. No model, no tool: what it "says" is scripted by project and by what was asked
// (a small set of intents), and what it "does" is a list of public events, each with the true thing behind it (the text read,
// the code written, the test output, the diff). planRun() makes the whole run at once; the engine plays it out over time.
// Tokens are counted from the text that goes in and comes out (about 3.5 characters a token); cost from the sample price.
import { ask as askBrain, quote } from '../brain/search.js';
import { inScope } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { costOf, AGENT_TOOLS } from '../fixtures/agents.js';
import { factsOf, projectSkill } from '../resources.js';
import { assess, graphOf, person, runsOf, testSummary, DAY } from '../model.js';
import { size } from '../ui/format.js';
import { modeOf } from '../mode.js';
import { w } from '../words.js';
import { capabilitiesOf } from '../testing/capabilities.js';
import { evidenceOf, coverageOf } from '../workflow/contract.js';
import { wantsChange, bare, skillMeant, proposalFor, skillFor, viewOf, viewText } from '../context/propose.js';
import { stepText, brainText, brainKnows, relationText } from '../context/answer.js';
import { readRef, stepIn } from '../context/refs.js';
import { revisionOf } from '../testing/pins.js';

export const tok = (s) => Math.max(1, Math.ceil(String(s ?? '').length / 3.5));
const BASE_IN = 380; // the runtime's own wrapper around the instructions, written once here so every count adds up from it

// ---------- context: what a run may read ----------
// Files and notes of the project. Each item's text is what the agent really reads when it is ticked.
export function contextItems(d, p) {
  const g = graphOf(d, p);
  const items = [];
  items.push({ id: 'goal', kind: 'note', name: 'Goal', text: p.goal || '(no goal yet)' });
  items.push({ id: 'draft', kind: 'note', name: `Draft workflow · ${g.nodes.length} steps`, text: draftText(d, p) });
  const sk = projectSkill(d, p); // the project's skill, read from the catalogue at the version its start pinned
  if (sk) items.push({ id: 'skill', kind: 'file', name: sk.name, text: sk.text });
  for (const [slot, f] of Object.entries(p.files ?? {})) {
    if (!f) continue;
    const body = d.fileText?.[f.name];
    items.push({ id: `file:${slot}`, kind: 'file', name: f.name, size: f.size, text: body ?? `${f.name} · ${size(f.size)}. Binary file: the agent sees its name, size and type, not its content.` });
  }
  for (const n of d.projectNotes?.[p.id] ?? []) items.push({ id: `note:${n.id}`, kind: 'note', name: n.name, text: n.text });
  return items;
}

export function draftText(d, p) {
  const g = graphOf(d, p);
  if (!g.nodes.length) return 'The draft has no steps yet.';
  const lines = [];
  const inGroup = new Set(g.groups.flatMap((x) => x.nodes));
  const nodeLine = (n) => `- ${n.name} (${n.type}${n.tool ? `, tool ${d.tools[n.tool]?.name ?? n.tool}` : ''}): ${n.purpose}`;
  if (g.groups.length) {
    for (const gr of g.groups) {
      lines.push(`${gr.label}${gr.kind === 'loop' ? ` (loop; ${gr.exit})` : ''}`);
      for (const id of gr.nodes) { const n = g.nodes.find((x) => x.id === id); if (n) lines.push(nodeLine(n)); }
    }
    for (const n of g.nodes.filter((x) => !inGroup.has(x.id))) lines.push(nodeLine(n));
  } else {
    for (const n of [...g.nodes].sort((a, b) => a.y - b.y || a.x - b.x)) lines.push(nodeLine(n));
  }
  return lines.join('\n');
}

// ---------- intents ----------
const INTENTS = [
  ['tool', /\b(build|make|write|create)\b.*\btool\b|\btool builder\b|\bchecker\b|เครื่องมือ/i],
  ['capability', /\bcapabilit|\bclient\b.*\bable\b|\bmust my client\b/i],
  ['failed', /\bfail|\berror|went wrong|\bruns?\b.*(last|week|summar)|summar.*\bruns?\b|ล้ม|ผิดพลาด/i],
  ['propose', /\bpropos|\bsuggest|\bchange\b|\bimprove|\bwithout\b|\bfix\b|เสนอ|แก้/i],
  ['missing', /\bmissing\b|\bblock|\bwhy\b.*\b(run|stuck|not)\b|can.?t run|cannot run|\bneed\b.*\bfrom me\b|\bready\b|ขาด|ติด/i],
  ['explain', /\bexplain|\bwhat does\b|\bhow does\b|\bsteps?\b|\bdraft\b|\bworkflow\b|อธิบาย|ทำอะไร/i],
];
export function intentOf(text) {
  for (const [k, re] of INTENTS) if (re.test(text)) return k;
  return 'unknown';
}
// what a person can ask, by what the project builds
export const askable = (p) => (modeOf(p).tools ? ASKABLE : ASKABLE.map((x) => (x === ASK_TOOL ? 'What must my client be able to do?' : x)));
const ASK_TOOL = 'Build the tool the draft needs';
export const ASKABLE = ['Explain the draft', 'What is missing before it can run?', 'Propose a change', 'Build the tool the draft needs', 'Summarise the failed runs'];

// ---------- the plan of one run ----------
// returns { intent, agent, version, model, input, context, steps:[…], fail? } ; steps: event · text · ask · need · proposal
export function planRun(d, { p, thread, text, setup, history = [], answering = null, fixed = null, reads = null, ask = null, attachments = [], mode = null, refs = [], task = null, unread = [] }) {
  const ver = setup.versionObj;
  const ctx = contextItems(d, p).filter((c) => setup.context.includes(c.id));
  const has = (id) => ctx.some((c) => c.id === id);
  const item = (id) => ctx.find((c) => c.id === id);
  const plan = {
    intent: fixed ? 'start' : answering ? 'answer' : intentOf(text), agent: setup.agent, version: ver.v, model: ver.model,
    input: text, context: ctx.map((c) => ({ id: c.id, kind: c.kind, name: c.name, tokens: tok(c.text) })),
    history: history.length, steps: [], ...(mode ? { mode, refs } : {}),
  };
  const S = plan.steps;
  const ev = (kind, title, artifact, ms, extra = {}) => S.push({ type: 'event', kind, title, artifact, ms, tokensIn: extra.tokensIn ?? tok(artifact?.text ?? ''), tokensOut: extra.tokensOut ?? 0, tool: extra.tool, agent: extra.agent });
  const say = (t) => S.push({ type: 'text', text: t });
  const read = (id, ms = 700) => { const c = item(id); if (c) ev('read', `Read ${c.kind === 'note' ? 'note' : 'file'} · ${c.name}`, { kind: 'text', name: c.name, text: c.text }, ms, { tool: 'read_project' }); return !!c; };
  const may = (tool) => ver.tools.includes(tool);
  const a = assess(d, p);
  const facts = factsOf(d, p.id).filter((f) => f.ok && (f.thread !== thread.id || history.some((m) => m.id === f.msg)));
  // a fact kept from an earlier message is read only by a version that may read project facts; reading it is an event
  let factsRead = false;
  const fact = (id) => {
    const f = facts.find((x) => x.id === id);
    if (!f || !may('read_facts')) return null;
    if (!factsRead) { factsRead = true; ev('read', `Read project facts · ${facts.length}`, { kind: 'text', name: `facts of ${p.name}`, text: facts.map((x) => `- ${x.text} (said in “${d.threads[x.thread]?.title ?? x.thread}”)`).join('\n') }, 300, { tool: 'read_facts' }); }
    return `⟦f:${id}⟧`;
  };
  // files attached to this message are read first; their text was read in the browser, nothing left it
  for (const f of attachments) {
    const body = f.text ?? `${f.name} · ${size(f.size)} · ${f.kind}. Not a text file: the agent sees its name, size and type only.`;
    plan.context.push({ id: `att:${f.name}`, kind: 'attachment', name: f.name, tokens: tok(body) });
    ev('read', `Read attachment · ${f.name}`, { kind: 'text', name: f.name, text: body }, 500, { tool: 'read_project' });
  }
  const noCtx = (what) => `${what} is not in this thread's context, so I did not read it. Tick it in Setup → Context if I should.`;

  if (fixed) { // a seeded answer (the start of a project, or a question back); its run row is made the same way as a live one
    if (reads) reads.forEach((id) => read(id, 700));
    else if (!read('skill', 900)) read('goal', 400);
    say(fixed);
    if (ask) S.push({ type: 'ask', ask });
    return finish(plan, setup, history);
  }

  // Ask, Propose changes: what the person may get back is decided here once, before any answer is made
  if (mode && plan.intent !== 'answer') {
    const done = byMode();
    if (done) return finish(plan, setup, history);
  }

  if (plan.intent === 'answer') {
    read('draft', 500);
    const csv = /csv|31|file|list|ไฟล์/i.test(text);
    const skillOnly = /skill|only|names|price|brand|product|สกิล/i.test(text);
    if (csv && !skillOnly) {
      say(`Understood: the span check will use protected-terms.csv. It is not attached yet: on the Start page you left it for later. Attach it there or with the paperclip here, and I will mark every term in it as a protected span.\nUntil then, Mark protected spans uses the skill's own four kinds: product names, prices, promotion dates and legal lines.`);
    } else if (skillOnly) {
      say(`Understood: the span check uses only what the skill lists: product names, prices, promotion dates and legal lines. protected-terms.csv stays left for later.\nThat is enough to write the checker. ${fact('f-approve') ? `And as you said, ${fact('f-approve')}, so a cut that touches a span goes to his review list, never straight out.` : ''}\n${modeOf(p).tools ? 'Next: ask me to build the tool, or to propose doing the check as a code step.' : 'The check on protected spans reads the same list.'}`);
    } else {
      say(`I read your answer as: “${text.trim().slice(0, 140)}”. It does not choose between the two lists, so I keep the skill's own four kinds (product names, prices, promotion dates, legal lines) until you say otherwise.`);
    }
    return finish(plan, setup, history);
  }

  if (plan.intent === 'unknown') {
    // first what the approved notes say, word for word; a version that may not read project facts does not look
    if (may('read_facts') && inScope(d, p).some((n) => currentOf(n))) {
      const r = askBrain(d, p, { q: text });
      if (r.words.length) {
        plan.asked = r; // engine.js keeps it as a record under the ID that the marks name
        const id = `ASK-${String((d.askSeq ?? 0) + 1).padStart(3, '0')}`;
        ev('read', w('pg.brain.ev'), { kind: 'text', name: id, text: r.hits.map((x) => { const q = quote(d, p, x); return `- ${q.name} v${q.version}, line ${x.line}: ${q.text}`; }).join('\n') || w('br.ask.none') }, 400, { tool: 'read_facts' });
        if (r.hits.length) { say(`${w(r.conflicts.length ? 'pg.brain.conflict' : 'pg.brain.found')}\n${r.hits.slice(0, 3).map((_, i) => `⟦a:${id}:${i}⟧`).join('\n')}`); return finish(plan, setup, history); }
        say(w('pg.brain.none'));
      }
    }
    say(`This preview has no answer for that. It is not a model: it answers a few kinds of question about this project, from its own data. You can ask:`);
    S.push({ type: 'suggest', items: askable(p) });
    return finish(plan, setup, history);
  }

  if (plan.intent === 'explain') {
    const g = graphOf(d, p);
    if (!has('draft')) { say(noCtx('The draft workflow')); return finish(plan, setup, history); }
    read('draft', 700);
    if (p.id === 'video') read('skill', 600);
    if (!g.nodes.length) { say(`The draft has no steps yet. Describe one in your words, or place it yourself on the workflow canvas.`); return finish(plan, setup, history); }
    const parts = g.groups.length
      ? g.groups.map((gr) => `${gr.label}: ${gr.nodes.map((id) => g.nodes.find((n) => n.id === id)?.name).filter(Boolean).join(', ')}${gr.kind === 'loop' ? ` (repeated for every cut, ${gr.limit?.retries ?? 0} retries at most)` : ''}.`).join('\n')
      : [...g.nodes].sort((x, y) => x.y - y.y).map((n, i) => `${i + 1}. ${n.name}: ${n.purpose}`).join('\n');
    const human = g.nodes.find((n) => n.type === 'human');
    say(`The draft has ${g.nodes.length} steps.\n${parts}${human ? `\n${fact('f-approve') ?? `${human.name}: ${human.purpose}`}` : ''}${a.blockers.length ? `\nIt cannot run yet: ${a.blockers.map((b) => b.short).join('; ')}.` : ''}`);
    return finish(plan, setup, history);
  }

  if (plan.intent === 'missing') {
    read('draft', 600);
    read('goal', 300);
    const list = a.blockers.map((b, i) => `${i + 1}. ${b.what}. ${b.why}`);
    const rest = a.checks.filter((c) => c.status === 'todo' || c.status === 'wait').map((c) => `${c.stage}: ${c.what}`);
    say(list.length
      ? `${list.length === 1 ? 'One thing stops' : `${list.length} things stop`} this draft from running:\n${list.join('\n')}${rest.length ? `\nAfter that, still to come: ${rest.join('; ')}.` : ''}${fact('f-approve') ? `\nKept from before: ${fact('f-approve')}.` : ''}${p.id === 'video' && graphOf(d, p).nodes.some((n) => n.tool === 'psc') ? '\nI can propose a way round the tool: do the span check as a code step inside this workflow. Ask me to propose it.' : ''}`
      : `Nothing blocks this project now.${rest.length ? ` Still to come: ${rest.join('; ')}.` : ''} Next action on the Overview: ${a.next.title}.`);
    return finish(plan, setup, history);
  }

  if (plan.intent === 'failed') {
    if (!may('read_runs')) { fail(plan, 'tool', { tool: 'read_runs' }); return finish(plan, setup, history); }
    const rows = runsOf(d, p);
    if (rows.length) {
      const week = rows.filter((r) => Date.now() - Date.parse(r.startedAt) < 7 * DAY);
      const failed = week.filter((r) => r.status === 'failed');
      const byStep = Object.entries(failed.reduce((m, r) => ({ ...m, [r.failedStep]: [...(m[r.failedStep] ?? []), r] }), {})).sort((x, y) => y[1].length - x[1].length);
      const g = graphOf(d, p);
      ev('read', `Read runs · last 7 days · ${week.length} rows`, { kind: 'text', name: 'run rows (Sample)', text: week.map((r) => `${r.id}  ${r.status.padEnd(9)} ${r.version}  ${r.failedStep ?? '—'}  ${r.error ?? ''}`).join('\n') }, 900, { tool: 'read_runs' });
      say(`In the last 7 days ${failed.length} of ${week.length} runs failed (Sample run rows).\n${byStep.map(([step, rs]) => `${g.nodes.find((n) => n.id === step)?.name ?? step}: ${rs.length} × “${rs[0].error}”`).join('\n')}\nThe one to look at first is ${g.nodes.find((n) => n.id === byStep[0]?.[0])?.name ?? 'none'}; open Runs to see each one and its trace.`);
      return finish(plan, setup, history);
    }
    const t = testSummary(d, p);
    if (t) {
      ev('read', `Read test rounds · ${t.runs.length}`, { kind: 'text', name: 'test rounds (Sample)', text: t.history.map((r) => `${r.id}  ${r.version}  ${r.passed}/${r.total}  ${r.note}`).join('\n') }, 800, { tool: 'read_runs' });
      const bad = t.history.filter((r) => r.passed < r.total);
      say(`This project has no run rows yet; its evidence is ${t.runs.length} test rounds (Sample). ${bad.length ? bad.map((r) => `${r.id} on ${r.version}: ${r.passed} of ${r.total} passed. ${r.note}`).join('\n') : 'None of them failed.'}${fact('f-cc04') ? `\n${fact('f-cc04')}.` : ''}`);
      return finish(plan, setup, history);
    }
    say(`Nothing has run in this project yet: there are no run rows and no test rounds, so there is nothing failed to summarise. Tests are run in Testing & evaluation.`);
    return finish(plan, setup, history);
  }

  if (plan.intent === 'propose') {
    if (!may('propose_change')) { fail(plan, 'tool', { tool: 'propose_change' }); return finish(plan, setup, history); }
    const pr = PROPOSALS[p.id]?.(d, p);
    if (!pr) { read('draft', 500); say(`I have no change scripted for ${p.name} in this preview. What I can do here: explain the draft, say what is missing, or summarise its failed runs.`); return finish(plan, setup, history); }
    if (pr.done) { say(pr.done); return finish(plan, setup, history); }
    // the person may have told the agent to work on chosen steps only (from the canvas): a change outside them is not proposed
    const scope = (thread.scope ?? []).filter((id) => graphOf(d, p).nodes.some((n) => n.id === id) || graphOf(d, p).groups.some((x) => x.id === id));
    if (scope.length) {
      const nameOf = (id) => graphOf(d, p).nodes.find((n) => n.id === id)?.name ?? graphOf(d, p).groups.find((x) => x.id === id)?.label ?? id;
      const touched = [...new Set(pr.changes.flatMap((c) => (c.op === 'add' ? [c.after, c.node.group].filter(Boolean) : [c.id])))];
      const outside = touched.filter((id) => !scope.includes(id) && !(graphOf(d, p).groups.find((x) => x.id === id)?.nodes ?? []).some((m) => scope.includes(m)));
      read('draft', 500);
      if (outside.length) {
        say(`You asked me to work on ${scope.map(nameOf).join(', ')} only. The change I have for this project also touches ${outside.map(nameOf).join(', ')}, so I have not proposed it. Choose those steps too, or ask me without a limit.`);
        return finish(plan, setup, history);
      }
    }
    read('draft', 700);
    if (p.id === 'video') read('skill', 500);
    ev('patch', `Wrote a proposed change · ${pr.changes.length} steps`, { kind: 'diff', proposal: pr.id, text: diffText(pr) }, 1100, { tool: 'propose_change', tokensOut: tok(diffText(pr)) });
    say(pr.say);
    S.push({ type: 'proposal', proposal: pr });
    return finish(plan, setup, history);
  }

  // Build Workflow: nothing is built inside Touchstone. What a step cannot do without is a requirement on the client, proven by evidence
  if (plan.intent === 'capability' || (plan.intent === 'tool' && !modeOf(p).tools)) {
    read('draft', 600);
    const g = graphOf(d, p), caps = modeOf(p).contract ? capabilitiesOf(d, p, g) : [];
    say(caps.length
      ? `In this project your client, Claude Code or Codex, does the work. The draft asks it for ${caps.length === 1 ? 'one capability' : `${caps.length} capabilities`}:\n${caps.map((c, i) => `${i + 1}. ${c.name}, for ${c.stepName}. Proven by: ${evidenceOf(g.nodes.find((n) => n.id === c.step)).filter((e) => e.required).map((e) => e.name).join(', ')}. ${w(`cap.${c.state}`)}.`).join('\n')}\nTo ask for one more, write it in the contract of its step: the capability, and the evidence that proves it.`
      : modeOf(p).tools ? 'This project builds an app: its steps call tools, so nothing is asked of a client.' : 'No step asks your client for anything special. When one needs it, write the capability in the contract of that step, with the evidence that proves it.');
    return finish(plan, setup, history);
  }

  if (plan.intent === 'tool') {
    if (p.id !== 'video') { read('draft', 500); say(`${p.name} needs no new tool: every tool step uses a registered tool${graphOf(d, p).nodes.some((n) => n.tool) ? ` (${graphOf(d, p).nodes.filter((n) => n.tool).map((n) => d.tools[n.tool]?.name).join(', ')})` : ''}. Tool Builder: Coming Soon.`); return finish(plan, setup, history); }
    if (!may('start_tool_builder')) { read('draft', 400); fail(plan, 'tool', { tool: 'start_tool_builder' }); return finish(plan, setup, history); }
    read('draft', 600);
    const brief = `Write the tool “Protected span checker” for the step Validate cut candidate of Video Wording Cleanup.\nInput: one cut (start_ms, end_ms) and the list of protected spans (start_ms, end_ms, reason); optional max_overlap_ms, default 0.\nOutput: safe (bool), overlap_ms (int), touched (the reasons of the spans it touches).\nRules: a cut that touches a span by even 1 ms is unsafe; spans may overlap each other; an empty list means safe.\nPermissions: no network, no files outside the sandbox, 2 s limit.${has('skill') ? '\nFrom the skill: never cut inside a protected span; keep 150 ms of silence around a cut.' : ''}`;
    ev('subagent-start', 'Started subagent · Tool Builder 1.4', { kind: 'text', name: 'brief to Tool Builder 1.4', text: brief }, 900, { tool: 'start_tool_builder', tokensOut: tok(brief) });
    if (has('skill')) ev('read', 'Tool Builder read · the skill’s Rules', { kind: 'text', name: 'video-wording-cleanup/SKILL.md · Rules', text: (projectSkill(d, p)?.text ?? '').split('## Rules')[1]?.split('## Steps')[0]?.trim() ?? '' }, 800, { agent: 'toolbuilder', tool: 'write_tool_files' });
    ev('toolspec', 'Made a ToolSpec · protected_span_checker', { kind: 'code', lang: 'json', name: 'toolspec.json', text: TOOLSPEC }, 2200, { agent: 'toolbuilder', tool: 'write_tool_files', tokensOut: tok(TOOLSPEC) });
    ev('code', 'Wrote the code · protected_span_checker.py', { kind: 'code', lang: 'python', name: 'protected_span_checker.py', text: CODE }, 4200, { agent: 'toolbuilder', tool: 'write_tool_files', tokensOut: tok(CODE) });
    ev('code', 'Wrote unit tests · test_protected_span_checker.py', { kind: 'code', lang: 'python', name: 'test_protected_span_checker.py', text: TESTS }, 3000, { agent: 'toolbuilder', tool: 'write_tool_files', tokensOut: tok(TESTS) });
    ev('test', 'Ran unit tests · 6 passed (Simulated)', { kind: 'output', name: 'pytest (Simulated)', text: TEST_OUT, simulated: true }, 2600, { agent: 'toolbuilder', tool: 'run_unit_test', tokensIn: tok(TESTS) + tok(CODE), tokensOut: tok(TEST_OUT) });
    ev('subagent-end', 'Subagent ended · Tool Builder 1.4', { kind: 'text', name: 'hand-back from Tool Builder 1.4', text: HANDBACK }, 500, { agent: 'toolbuilder', tokensOut: tok(HANDBACK) });
    say(`Tool Builder 1.4 wrote Protected span checker: a ToolSpec, ${CODE.split('\n').length} lines of Python and 6 unit tests, all passing in the sandbox (Simulated: the preview ran no code). Open each one in Activity.\nIt now waits for your approval. Approving here sends it on to Kanya Srisuk's review; it is registered only in Tool Builder (Coming Soon), so the Overview still counts it as a blocker until then.`);
    S.push({ type: 'need', need: { kind: 'approve', title: 'Approve the tool candidate Protected span checker?', detail: `Approve sends the ToolSpec, the code and the 6 tests to Kanya Srisuk for review. Decline keeps them in this thread only. Nothing is registered here (Tool Builder: Coming Soon).`, tool: 'psc' } });
    ev('approval', 'Waits for approval · Protected span checker', { kind: 'text', name: 'what Approve sends on', text: `toolspec.json\nprotected_span_checker.py\ntest_protected_span_checker.py\npytest output (Simulated)\n\nTo: Kanya Srisuk (tool reviewer). Registration: Tool Builder (Coming Soon).` }, 200, { tokensIn: 0 });
    return finish(plan, setup, history);
  }
  return finish(plan, setup, history);

  // true when the message is answered here; false leaves it to the kinds of question below
  function byMode() {
    const g = graphOf(d, p), nodes = refs.filter((r) => r.kind === 'node'), know = refs.filter((r) => r.kind !== 'node');
    if (unread.length) say(unread.join('\n'));
    if (know.length && !may('read_facts')) { fail(plan, 'tool', { tool: 'read_facts' }); return true; }
    if (nodes.length) ev('read', w('ctx.ev.steps', { names: nodes.map((r) => readRef(d, p, r).name).join(', ') }), { kind: 'text', name: w('ctx.rev', { rev: nodes[0].version }), text: nodes.map((r) => stepText(d, p, stepIn(g, r.id))).join('\n\n') }, 500, { tool: 'read_project' });
    for (const r of know.filter((x) => x.id !== '*')) { const x = readRef(d, p, r); ev('read', w('ctx.ev.item', { kind: w(`ctx.kind.${r.kind}`), name: x.name, v: x.v }), { kind: 'text', name: `${x.name} ${x.v}`, text: x.content || w('ctx.an.noText') }, 400, { tool: 'read_facts' }); }
    const cite = (q, list, need) => {
      const id = `ASK-${String((d.askSeq ?? 0) + 1).padStart(3, '0')}`, b = brainText(d, p, { q, refs: list, id, need });
      plan.asked = b.asked; // engine.js keeps it as a record under the ID that the marks name
      ev('read', w('pg.brain.ev'), { kind: 'text', name: id, text: b.read }, 400, { tool: 'read_facts' });
      return b;
    };
    const change = wantsChange(text);
    if (mode === 'propose') return propose(g, change);

    // ---------- Ask: reads and answers, nothing else ----------
    if (change || (!refs.length && plan.intent === 'tool' && modeOf(p).tools)) {
      if (!refs.length) read('draft', 500);
      say(w(nodes.length ? 'ctx.an.noChangeStep' : 'ctx.an.noChange', { names: nodes.map((r) => readRef(d, p, r).name).join(', ') }));
      S.push({ type: 'offer', offer: { text: bare(text), refs, task: skillMeant(d, p, text) } });
      return true;
    }
    const notes = know.filter((r) => r.kind === 'brain');
    if (nodes.length) {
      const steps = nodes.map((r) => stepIn(g, r.id));
      if (!know.length) { say(steps.map((x) => stepText(d, p, x)).join('\n\n')); return true; }
      const lines = steps.flatMap((n) => know.filter((r) => ['brain', 'skill'].includes(r.kind) && r.id !== '*').map((r) => relationText(d, p, n, r)));
      say(lines.join('\n') || stepText(d, p, steps[0]));
      if (notes.length) { const all = notes.some((r) => r.id === '*'); say(cite(all ? text : `${text} ${steps.map((n) => `${n.name ?? n.label} ${n.purpose ?? ''}`).join(' ')}`, notes, all ? null : 1).text); }
      say(w('ctx.an.testShows'));
      return true;
    }
    if (notes.length) { say(cite(text, notes).text); }
    for (const r of know.filter((x) => x.kind !== 'brain')) { const x = readRef(d, p, r); say(w('ctx.an.item', { name: x.name, v: x.v, scope: x.scope, source: x.source, text: firstWords(x.content) })); }
    if (know.length) return true;
    if (may('read_facts') && ['propose', 'unknown'].includes(plan.intent) === false && brainKnows(d, p, text)) { say(cite(text, []).text); return true; }
    if (plan.intent === 'propose' || (plan.intent === 'unknown' && may('read_facts'))) { // a question that only sounds like a change
      const b = may('read_facts') ? cite(text, []) : null;
      if (b) say(b.text);
      if (!b?.found) { say(w('ctx.an.canAsk')); S.push({ type: 'suggest', items: askable(p).filter((x) => !wantsChange(x)) }); }
      return true;
    }
    return false;
  }

  // ---------- Propose changes: a list of changes, or a Skill as a draft; nothing is written ----------
  function propose(g, change) {
    if (!task && (task = skillMeant(d, p, text))) text = bare(text);
    if (!may('propose_change')) { fail(plan, 'tool', { tool: 'propose_change' }); return true; }
    const put = (pr, words) => {
      const uses = refs, base = revisionOf(g), view = pr.target ? null : viewOf(d, p, pr), diff = pr.target ? pr.skill.content : viewText(view);
      ev('patch', pr.target ? w('ctx.ev.skill') : w('ctx.ev.patch', { n: pr.changes.length }), { kind: 'diff', proposal: pr.id, text: diff }, 900, { tool: 'propose_change', tokensOut: tok(diff) });
      say(words);
      S.push({ type: 'proposal', proposal: { ...pr, base, uses, view, mode: 'propose', from: { text, refs, task } } });
      return true;
    };
    if (task) { const r = skillFor(d, p, { task, text }); if (r.say) { say(r.say); return true; } return put(r.pr, w(task.kind === 'skill-new' ? 'ctx.pp.saySkillNew' : 'ctx.pp.saySkillChange', { name: r.pr.skill.name, v: r.pr.skill.base ?? '' })); }
    if (plan.intent === 'tool' && !refs.length) return false;
    const r = proposalFor(d, p, { text, refs });
    if (r && !refs.length) read('draft', 500);
    if (r?.say) { say(r.say); return true; }
    if (r) return put(r.pr, w('ctx.pp.say', { title: r.pr.title }));
    if (!change && plan.intent !== 'propose') { if (plan.intent !== 'unknown') return false; say(w('ctx.pp.unknown')); return true; }
    // no words it knows: the one change scripted for this project, when it stays on the chosen steps
    const pr = PROPOSALS[p.id]?.(d, p);
    if (!pr) { read('draft', 500); say(w('ctx.pp.unknown')); return true; }
    if (pr.done) { say(pr.done); return true; }
    const scope = refs.filter((x) => x.kind === 'node').flatMap((x) => [x.id, ...(g.groups.find((y) => y.id === x.id)?.nodes ?? [])]);
    if (scope.length) {
      const nameOf = (id) => g.nodes.find((n) => n.id === id)?.name ?? g.groups.find((x) => x.id === id)?.label ?? id;
      const outside = [...new Set(pr.changes.flatMap((c) => (c.op === 'add' ? [c.after] : [c.id])))].filter((id) => !scope.includes(id));
      if (outside.length) { say(w('ctx.pp.outside', { steps: refs.filter((x) => x.kind === 'node').map((x) => nameOf(x.id)).join(', '), others: outside.map(nameOf).join(', ') })); return true; }
    } else read('draft', 700);
    if (p.id === 'video') read('skill', 500);
    return put(pr, pr.say);
  }
}
const firstWords = (t) => { const x = String(t ?? '').replace(/^---[\s\S]*?\n---\n/, '').trim(); return x.length > 320 ? `${x.slice(0, 320).replace(/\s+\S*$/, '')}…` : x || w('ctx.an.noText'); };

function fail(plan, kind, { tool } = {}) {
  const t = AGENT_TOOLS[tool]?.name ?? tool;
  plan.fail = { kind: 'tool', at: plan.steps.length, what: `Tool refused: ${t}`, why: `${plan.agentName ?? 'This agent'} ${plan.version} may not use ${t}; that permission is not in this version.`, todo: 'Choose a version that has it in Setup (3.2 has it), or ask for something that needs no tool.', tool };
}

// counts what each step reads and writes, checks the budget and cuts the plan where it is reached
function finish(plan, setup, history) {
  const ver = setup.versionObj;
  plan.agentName = setup.agentName;
  if (plan.fail?.kind === 'tool') plan.fail.why = `${setup.agentName} ${ver.v} may not use ${AGENT_TOOLS[plan.fail.tool]?.name ?? plan.fail.tool}; that permission is not in this version.`;
  // the context is given as files the agent may read; it costs tokens when a read event reads it, not before
  const histIn = history.reduce((s, m) => s + tok(m.text), 0);
  let used = 0;
  let calls = 0;
  let spent = 0;
  const budget = setup.budget;
  const first = BASE_IN + tok(ver.instructions) + histIn + tok(plan.input);
  plan.promptTokens = first;
  for (let i = 0; i < plan.steps.length; i++) {
    const s = plan.steps[i];
    if (s.type === 'text') { s.tokensIn = i === firstText(plan) ? first : 0; s.tokensOut = tok(s.text); }
    if (s.type === 'suggest') { s.tokensIn = 0; s.tokensOut = tok(s.items.join(' ')); }
    if (s.type === 'event' && i === 0) s.tokensIn += first;
    const add = (s.tokensIn ?? 0) + (s.tokensOut ?? 0);
    if (s.type === 'event' && s.tool) calls += 1;
    const model = s.agent === 'toolbuilder' ? 'builder-m' : ver.model;
    const cost = costOf(model, s.tokensIn ?? 0, s.tokensOut ?? 0);
    if (!plan.fail && (used + add > budget.tokens || spent + cost > budget.usd + 1e-9 || calls > budget.toolCalls)) {
      const which = used + add > budget.tokens ? 'tokens' : spent + cost > budget.usd + 1e-9 ? 'usd' : 'calls';
      plan.fail = {
        kind: 'budget', at: i, which,
        what: 'Run budget reached',
        why: which === 'tokens' ? `This answer needed about ${(used + add).toLocaleString('en')} tokens by this point; the thread's budget is ${budget.tokens.toLocaleString('en')}.`
          : which === 'usd' ? `This answer would cost more than the thread's budget of $${budget.usd.toFixed(2)}.`
            : `This answer needed more than ${budget.toolCalls} tool calls, the thread's budget.`,
        todo: 'Raise the run budget in Setup, or ask a shorter question.',
      };
      // the part of the text that fits in what was left
      if (s.type === 'text') { const left = Math.max(0, budget.tokens - used - (s.tokensIn ?? 0)); s.cut = Math.max(0, Math.min(s.text.length, Math.floor(left * 3.5))); }
      break;
    }
    used += add; spent += cost;
  }
  if (plan.fail) plan.steps = plan.steps.slice(0, plan.fail.at + (plan.steps[plan.fail.at]?.cut != null ? 1 : 0));
  return plan;
}
const firstText = (plan) => plan.steps.findIndex((s) => s.type === 'text');

// ---------- proposals (changes to the draft as a diff) ----------
export function diffText(pr) {
  return pr.changes.map((c) => {
    if (c.op === 'add') return `+ added   ${c.node.name} (${c.node.type})${c.after ? ` after ${c.afterName}` : ''}\n          ${c.node.purpose}`;
    if (c.op === 'remove') return `− removed ${c.from.name}`;
    return `~ changed ${c.from.name}\n          type  ${c.from.type} → ${c.to.type}${c.from.tool !== c.to.tool ? `\n          tool  ${c.fromTool ?? 'none'} → ${c.toTool ?? 'none'}` : ''}${c.from.name !== c.to.name ? `\n          name  ${c.from.name} → ${c.to.name}` : ''}\n          does  ${c.to.purpose}${c.code ? `\n\n${c.code}` : ''}`;
  }).join('\n\n');
}

const SPAN_CODE = `def check(cut, spans, max_overlap_ms=0):
    worst, touched = 0, []
    for s in spans:
        overlap = min(cut["end_ms"], s["end_ms"]) - max(cut["start_ms"], s["start_ms"])
        if overlap > 0:
            worst = max(worst, overlap)
            touched.append(s["reason"])
    return {
        "safe": worst <= max_overlap_ms,
        "overlap_ms": max(worst, 0),
        "touched": touched,
    }`;

const PROPOSALS = {
  video(d, p) {
    const g = graphOf(d, p);
    const v = g.nodes.find((n) => n.id === 'validate');
    if (!v) return null;
    if (modeOf(p).contract) {
      if (g.nodes.some((n) => n.id === 'explain-review')) return { done: 'This change is already in the draft: a cut that goes to the review list carries its reason. I have no other change scripted for this project.' };
      return {
        id: 'pr-video-note', title: 'Say why a cut goes to review',
        say: 'Proposed change: one more step for your client. Beside every cut it moves to the review list, it writes the protected span the cut touches and by how many milliseconds, so the editor sees why.\nIts contract asks for that note as evidence. Nothing changes until you press Apply.',
        changes: [{ op: 'add', node: { id: 'explain-review', type: 'agent', name: 'Note why it goes to review', group: 'each-cut', x: 1, y: 6.5, executor: 'external', purpose: 'Writes the protected span and the overlap beside the cut, for the editor.', evidence: [{ id: '1', name: 'The reason beside every cut in review', type: 'output', required: true }], onFail: 'ask' }, after: 'review', afterName: 'Move to review list' }],
      };
    }
    if (v.type === 'code' && !v.tool) return { done: 'This change is already in the draft: Validate cut candidate is a code step and needs no new tool. I have no other change scripted for this project.' };
    return {
      id: 'pr-video-span',
      title: 'Check spans in a code step instead of a new tool',
      say: `Proposed change: do the span check as a ${SPAN_CODE.split('\n').length}-line code step inside this workflow, instead of waiting for a new registered tool. The check is plain arithmetic, used by this workflow only; the skill's pattern says a code step is the better fit then.\nIt also adds one step so the editor sees why each cut went to review.\nNothing changes until you press Apply. The diff is below and in Activity.`,
      changes: [
        { op: 'change', id: 'validate', from: { name: v.name, type: v.type, tool: v.tool, purpose: v.purpose }, fromTool: d.tools[v.tool]?.name, to: { name: 'Validate cut candidate', type: 'code', tool: null, purpose: 'Checks one cut against every protected span in code: overlap in ms and the spans it touches. No tool needed.' }, toTool: null, code: SPAN_CODE },
        { op: 'add', node: { id: 'explain-review', type: 'code', name: 'Note why it goes to review', group: 'each-cut', x: 1, y: 6.5, purpose: 'Writes the overlapping span and its reason beside the cut, for the editor.' }, after: 'review', afterName: 'Move to review list' },
      ],
    };
  },
  course(d, p) {
    const g = graphOf(d, p);
    const r = g.nodes.find((n) => n.id === 'rules');
    if (!r) return null;
    if (/grapheme|letter/.test(r.purpose)) return { done: 'This change is already in the draft: the title rules count Thai letters as people see them. I have no other change scripted for this project.' };
    return {
      id: 'pr-course-len',
      title: 'Count Thai title length as people see it',
      say: 'Proposed change: Check title rules counts the length of a title in letters as a reader sees them (grapheme clusters), not in code points, so tone marks no longer make a Thai title look longer. This is the cause behind CC-04 in round tr-c2.\nNothing changes until you press Apply.',
      changes: [
        { op: 'change', id: 'rules', from: { name: r.name, type: r.type, tool: r.tool, purpose: r.purpose }, to: { name: r.name, type: r.type, tool: r.tool, purpose: 'Length 12–60 letters as a reader sees them (grapheme clusters), no all-capital words, level in the title matches the card.' } },
      ],
    };
  },
};

// ---------- the fixture files of the tool job (shown, never run) ----------
export const TOOLSPEC = `{
  "name": "protected_span_checker",
  "version": "0.1.0-candidate",
  "summary": "Says whether one cut overlaps any protected span, and by how many milliseconds.",
  "inputs": {
    "cut": { "type": "object", "required": true, "properties": { "start_ms": "int", "end_ms": "int" } },
    "spans": { "type": "array", "required": true, "items": { "start_ms": "int", "end_ms": "int", "reason": "str" } },
    "max_overlap_ms": { "type": "int", "required": false, "default": 0 }
  },
  "outputs": {
    "safe": "bool",
    "overlap_ms": "int",
    "touched": "array of str"
  },
  "permissions": { "network": false, "files": "sandbox only", "time_limit_s": 2 },
  "tests": "test_protected_span_checker.py"
}`;

export const CODE = `"""Protected span checker: does one cut touch a protected span?

Candidate written by Tool Builder 1.4 for Video Wording Cleanup.
Shown in the preview, never run.
"""


def overlap_ms(a_start, a_end, b_start, b_end):
    """Length of the overlap of two time ranges in ms; 0 when they do not meet."""
    return max(0, min(a_end, b_end) - max(a_start, b_start))


def check(cut, spans, max_overlap_ms=0):
    if cut["end_ms"] < cut["start_ms"]:
        raise ValueError("cut ends before it starts")
    worst = 0
    touched = []
    for span in spans:
        o = overlap_ms(cut["start_ms"], cut["end_ms"], span["start_ms"], span["end_ms"])
        if o > 0:
            worst = max(worst, o)
            touched.append(span["reason"])
    return {
        "safe": worst <= max_overlap_ms,
        "overlap_ms": worst,
        "touched": touched,
    }


def run(payload):
    return check(payload["cut"], payload["spans"], payload.get("max_overlap_ms", 0))`;

export const TESTS = `from protected_span_checker import check

PRICE = {"start_ms": 12_400, "end_ms": 13_900, "reason": "price: 24,900 baht"}
NAME = {"start_ms": 3_000, "end_ms": 3_800, "reason": "product name: Lamai sofa"}


def test_cut_before_every_span_is_safe():
    assert check({"start_ms": 1_000, "end_ms": 2_000}, [PRICE, NAME])["safe"]


def test_cut_inside_a_price_is_unsafe():
    out = check({"start_ms": 12_900, "end_ms": 13_100}, [PRICE])
    assert out == {"safe": False, "overlap_ms": 200, "touched": ["price: 24,900 baht"]}


def test_touching_by_one_ms_is_unsafe():
    assert not check({"start_ms": 13_899, "end_ms": 14_500}, [PRICE])["safe"]


def test_cut_that_ends_where_a_span_starts_is_safe():
    assert check({"start_ms": 2_000, "end_ms": 3_000}, [NAME])["safe"]


def test_empty_span_list_is_safe():
    assert check({"start_ms": 0, "end_ms": 500}, [])["safe"]


def test_allowed_overlap():
    assert check({"start_ms": 13_850, "end_ms": 14_000}, [PRICE], max_overlap_ms=60)["safe"]`;

export const TEST_OUT = `SIMULATED OUTPUT · written for the preview, no code was run
============================= test session starts ==============================
sandbox: python 3.12, no network, 2 s per test
collected 6 items

test_protected_span_checker.py::test_cut_before_every_span_is_safe PASSED   [ 16%]
test_protected_span_checker.py::test_cut_inside_a_price_is_unsafe PASSED    [ 33%]
test_protected_span_checker.py::test_touching_by_one_ms_is_unsafe PASSED    [ 50%]
test_protected_span_checker.py::test_cut_that_ends_where_a_span_starts_is_safe PASSED [ 66%]
test_protected_span_checker.py::test_empty_span_list_is_safe PASSED         [ 83%]
test_protected_span_checker.py::test_allowed_overlap PASSED                 [100%]

============================== 6 passed in 0.04s ===============================`;

export const HANDBACK = `Tool Builder 1.4 hands back:
- toolspec.json (inputs, outputs, permissions)
- protected_span_checker.py (candidate 0.1.0)
- test_protected_span_checker.py (6 tests, all passed in the sandbox, Simulated)
Not registered. Needs a person to approve, then Kanya Srisuk's review in Tool Builder.`;

export const personName = (d, id) => person(d, id).name;
