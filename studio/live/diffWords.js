// What differs between two versions of a workflow, in the words of the pages: never the names of the kept file, never its JSON. No DOM and no store: tested without a browser.
import { FACT } from './english.js';
import { list, ruleWords } from './map.js';

const FIELD = { name: 'Name', kind: 'Kind', does: 'What it does', purpose: 'What it does', who: 'Done by', executor: 'Done by', from: 'Reads', check: 'Checks', checks: 'Checks written by hand', checksMore: 'Checks written by hand', marks: 'Critical checks', skills: 'Skills', skill: 'Skill', notes: 'Notes', brain: 'Notes', tool: 'Tool', tools: 'Tools', with: 'Inputs', set: 'Settings', put: 'Its result is', asks: 'Asks for', approver: 'Approver', where: 'Where it runs', outputs: 'Outputs', constraints: 'Keep to this', instructions: 'Instructions', deliver: 'Where it goes', language: 'Language', evidence: 'Hands in', reads: 'Reads', type: 'Kind',
  must: 'Must have', not: 'Must not have', options: 'Choices', help: 'Help text', input: 'Input', given: 'Input', expect: 'Expected', want: 'Right end', important: 'Critical', off: 'Taken out', empty: 'Left empty on purpose', markWhy: 'Why it is not critical any more', files: 'Files', reply: 'Reply to check', edge: 'Length', label: 'Name', paths: 'Paths', onFail: 'When it fails', fails: 'When it fails', retries: 'Retries', onMissing: 'When something is missing', capability: 'Needs', wanted: 'Tool it needs', critical: 'Critical', required: 'Required', text: 'Text', to: 'Goes to', do: 'Then' };
const VALUE = { who: { ai: 'AI', code: 'dotline', person: 'A person', client: 'The person’s own AI', sender: 'the person who sent it in' }, do: { stop: 'the work stops', person: 'a person takes over', answer: 'a set answer is given', step: 'another step goes on' }, where: { client: 'The person’s own AI' }, approver: { requester: 'The person who asked for it' }, put: { facts: 'kept for later steps', answer: 'the answer' }, want: { pass: 'It gives a result', ask: 'It asks for what is missing', reject: 'It refuses' },
  kind: { ai: 'AI', check: 'Check', gate: 'Approval', tool: 'Tool', ask: 'Asks for what is missing', sort: 'Sort', person: 'Work of a person', text: 'Short text', long: 'Long text', number: 'Number', choice: 'One of a list', file: 'File' } };
const spaced = (k) => { const t = String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** the name of a field of a step, an input, an output or a case */
export const fieldWords = (k) => FIELD[k] ?? spaced(k);
/** “answer:s1”, “field:f1”, “fact:decision” → what it is about. nameOf: id → its name */
export function sourceWords(x, nameOf = (id) => id) {
  const m = /^(answer|field|fact|file):(.+)$/.exec(x); if (!m) return x === 'answer' ? 'the answer before it' : null;
  return m[1] === 'answer' ? `what “${nameOf(m[2])}” gives` : `“${FACT[m[2]] ?? nameOf(m[1] === 'file' ? m[2].split('.')[0] : m[2])}”`;
}
/** a value as a person reads it */
export function valueWords(k, v, nameOf = (id) => id) {
  const blank = v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); if (blank) return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v !== 'object') return VALUE[k]?.[v] ?? sourceWords(String(v), nameOf) ?? (['must', 'not', 'expect'].includes(k) ? String(v).replace(/^output:([^:]+):\s*([^]+)$/i, (_, o, word) => `“${word}” in ${nameOf(o)}`) : k === 'skills' ? String(v).replace(/^(.+)@(\w+)$/, (_, id, n) => `${nameOf(id)}, version ${n}`) : String(v));
  if (Array.isArray(v)) return v.map((x) => valueWords(k, x, nameOf)).join('\n');
  if (typeof v.rule === 'string' && ['check', 'rules'].includes(k)) return ruleWords(v, new Proxy({}, { get: (_, id) => nameOf(id) }));
  if (typeof v.text === 'string' && ['checks', 'checksMore', 'marks'].includes(k)) return `${v.text}${v.critical ? ' (critical)' : ''}${v.rule ? `\nRule: “${v.rule}”` : ''}`;
  if (v.id && v.version && v.kind) return `${nameOf(v.id)}, version ${v.version}`;
  return Object.entries(v).filter(([q, x]) => q !== 'id' && !(x === null || x === '')).map(([q, x]) => `${['input', 'with', 'set'].includes(k) ? nameOf(q) === q ? spaced(q) : nameOf(q) : fieldWords(q)}: ${valueWords(q, x, nameOf)}`).join('\n') || (v.name ?? '—');
}
