// The one list of what a project lacks, made from the checks of Validate workflow (validate.js) and what stands outside the drawing: the goal and the test cases. In the live app the server makes it (server/studio/lacks.ts)
// and every page counts from what it sent. What is Coming Soon (a version, an approval, a release) is no row. No DOM, no AI.
// A row: { id, kind, code?, check, step, field, text, group, blocks, broken?, hand?, open: { page, step? or frame?, field? }, … what the control that mends it needs }
// hand: false = no form of the app fills it: the step opens, and only another step, in its place or before it, takes the row away (what the agent left half written, a label no step gives, a port of the wrong sort)
// The server adds two kinds of its own, the words of the Architect (server/studio/lacks.ts): cannot, a part it leaves out, and toWrite, a note somebody has to write. A person may put either aside
// group: agent = can be filled from what was asked for · person = a decision or a fact nobody gave · connect = a client, a tool or a file that is not connected: nobody can fill it here
import { w } from '../words.js';
import { refText } from '../resources.js';
import { noExample } from '../model.js';
import { checkWorkflow, goalWritten } from './validate.js';
import { ruleKey } from './contract.js';
import { cardRows } from './card.js';
import '../words.once.js';

const GROUP = { noApprover: 'person', context: 'person', ref: 'person', file: 'connect', tool: 'connect', toolNoSpec: 'connect', client: 'connect' };
const TOOLS = ['tool-wanted', 'missing-tool-definition', 'tool-spec-refused', 'unknown-tool']; // a tool or a code that has to be made first
// the field of a step that a row is about; a row without one is about its lines
const FIELD = { noPurpose: 'purpose', noEvidence: 'evidence', noCapability: 'capability', noCheck: 'checks', noRuleCheck: 'checks', noApprover: 'who', noExecutor: 'executor', toolMissing: 'tool', noDefault: 'paths', pathRule: 'paths', noField: 'paths', loopOver: 'over', loopLimit: 'limit', loopEmpty: 'steps', ref: 'context', context: 'context', unbound: 'source', deadEnd: 'goesTo' };
const group = (i) => (i.kind === 'live' ? (TOOLS.includes(i.code) ? 'connect' : i.person ? 'person' : 'agent') : GROUP[i.kind] ?? 'agent');
const detail = (i) => i.input ?? i.slot ?? i.tool ?? i.path ?? (i.rule ? ruleKey(i.rule) : null) ?? (i.pin ? refText(i.pin.ref) : null) ?? (i.ref ? refText(i.ref) : null) ?? i.from ?? i.field ?? null;

export function lackRows(d, p) {
  const g = d.graphs[p.graph], r = checkWorkflow(d, p), seen = new Set(), out = [];
  const add = ({ node: at = null, soft, person, readers, group: loop, ...i }, check, more = {}) => {
    const node = at, of = group({ ...i, person }), what = detail(i), base = [i.code ?? i.kind, node, what === node ? null : what].filter((x) => x != null).join(':'), field = FIELD[i.kind] ?? i.field ?? null;
    let id = base; for (let k = 2; seen.has(id); k += 1) id = `${base}~${k}`; seen.add(id);
    // a rule of the Skill that no check carries is written on a check, or on the first step the client does
    const step = i.kind === 'noRuleCheck' ? (g.nodes.find((n) => n.type === 'check') ?? g.nodes.find((n) => ['agent', 'capability'].includes(n.type)))?.id ?? null : node;
    out.push({ ...i, id, check, step: node, field, group: of, blocks: of !== 'connect', ...(of !== 'connect' && (i.kind === 'live' || i.kind === 'noDefault') ? { hand: false } : {}), ...(['revoked', 'archived', 'retired'].includes(i.pin?.state) ? { broken: true } : {}), open: { page: 'canvas', ...(step ? { [g.groups.some((x) => x.id === step) ? 'frame' : 'step']: step } : {}), ...(field ? { field } : {}) }, ...more });
  };
  if (!goalWritten(p)) add({ kind: 'goal', text: w('chk.goal.todo') }, null, { field: 'goal', blocks: false, open: { page: 'overview', field: 'goal' } });
  if (!g.nodes.length) add({ kind: 'empty', text: w('val.empty') }, null);
  for (const c of [...r.design, ...r.ready]) for (const i of c.items) if (!i.soft || i.kind === 'client') add(i, c.id);
  if (noExample(d, p)) add({ kind: 'cases', text: w('lk.cases') }, null, { field: 'cases', blocks: false, open: { page: 'cases' } });
  return [...out.filter((x) => x.group !== 'connect'), ...out.filter((x) => x.group === 'connect')];
}

/** what one run needs and no fault of the workflow: it stands under “At the run”, is not counted, and never leads to the agent */
export const atRun = (r) => ['input', 'ability', 'connect'].includes(r.sort);
/** what makes the workflow unfinished: the one number of every page */
export const toFill = (rows) => rows.filter((r) => r.stops === 'design');
/** worth doing, and stops nothing: the goal, a test case, a note to write */
export const alsoOpen = (rows) => rows.filter((r) => !atRun(r) && r.stops !== 'design');
/** the words of the press that opens the place of a row */
export const byHand = (r) => (r.sort === 'decide' && cardRows([r]).length ? 'oc.answer' : r.words ? 'lk.words' : r.kind === 'toWrite' ? 'lk.write' : r.hand === false || atRun(r) ? 'lk.open' : 'lk.byHand');
/** what may stand in colour: what stops the draft and was there when a person pressed Validate, and what worked and is broken. Everything else that is unfinished is grey */
export const hotOf = (d, p) => { const pressed = new Set(d.validations?.[p.id]?.ids ?? []); return (p.live?.lacks ?? []).filter((r) => r.broken || (r.blocks && pressed.has(r.id))); };
