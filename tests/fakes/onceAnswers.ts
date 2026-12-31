// Recorded shapes of an answer of the Architect, made up for tests of ONCE (no model wrote them): one with questions beside a whole draft, and one that still asks for a tool nobody has. Neither is about the work of a real project.
import { FIRST } from './workflowAnswers.ts';
const STEP = { ...FIRST.steps[0], ability: '' }, FIELD = FIRST.fields[0];
export const ASKS = {
  ...FIRST, name: 'Contract summary', summary: 'The contract is read and put in short words.', left: [], cases: [{ name: 'Usual', given: ['The rent is 900 a month.'], must: ['900'], never: [], want: 'pass' }],
  requirements: { goal: 'A short summary of a contract', constraints: [], inputs: ['Contract'], outputs: ['Summary'] }, fields: [{ ...FIELD, name: 'Contract', kind: 'long' }],
  steps: [{ ...STEP, name: 'Read the contract', orders: 'List the duties in the contract.' }, { ...STEP, name: 'Write the summary', orders: 'Write the summary from the duties.' }],
  outputs: [{ id: 'summary', name: 'Summary', kind: 'text', from: 'answer' }],
  decide: [
    { step: 'Read the contract', what: 'What happens with a duty that has no date?', why: 'The rules do not say it.', choices: [{ value: 'flag', label: 'Name it in the summary', effect: 'The summary gets a line for each.' }, { value: 'drop', label: 'Leave it out', effect: 'The summary holds dated duties only.' }], advice: 'flag' },
    { step: '', what: 'Who reads the summary?', why: 'The words depend on it.', choices: [], advice: '' },
    { step: 'Write the summary', what: 'One rule says at most 100 words, another says every duty in full. Which holds?', why: 'The two rules cannot both hold.', choices: [{ value: 'short', label: 'At most 100 words', effect: 'Duties are shortened.' }, { value: 'full', label: 'Every duty in full', effect: 'The limit goes away.' }], advice: '' },
  ],
};
/** as Architect 2 answers where the app has no tool for the work */
export const AGAIN = {
  ...FIRST, name: 'Recording', summary: 'The recording is planned and cut.', left: [], cases: FIRST.cases, requirements: { goal: 'A shorter recording', constraints: [], inputs: ['Notes'], outputs: ['Cut recording'] }, fields: [{ ...FIELD, name: 'Notes', kind: 'long' }],
  steps: [{ ...STEP, name: 'Plan the cuts', where: 'client', orders: 'Plan the cuts.', outputs: [{ id: 'cuts', name: 'Cuts', kind: 'json' }] }, { ...STEP, name: 'Cut the recording', kind: 'tool', orders: '', thai: '', tool: 'wanted:cut-sound', with: [{ input: 'cuts', from: 'fact:cuts' }], put: 'facts' }, { ...STEP, name: 'Listen to it', kind: 'gate', orders: 'Listen to every join.', thai: '' }],
  wanted: [{ id: 'cut-sound', name: 'Cut a recording', purpose: 'Applies the cut list to a copy of the recording.', inputs: [{ id: 'cuts', name: 'Cut list', about: '', must: true, kind: 'json' }], outputs: [{ id: 'cut', name: 'Cut recording', about: '', kind: 'sound' }, { id: 'seconds', name: 'Length', about: '', kind: 'number' }], programs: [], packages: [], seconds: 60, why: 'No tool here does it.' }],
  outputs: [{ id: 'cut_recording', name: 'Cut recording', kind: 'sound', from: 'file:Cut the recording.cut' }],
};
