// What the pretend Architect answers (claude.mjs reads it from its home): a first draft of several steps, a change of it, and a first draft that does not hold together. Made up for tests; no model wrote it.
const STEP = { name: '', kind: 'ai', where: 'app', orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: { trim: true, least: 1, most: 60, notEnd: [] as string[], how: '<=', table: '', key: '' }, put: 'answer', outputs: [] as object[] };
const FIELD = { name: '', kind: 'text', must: true, help: '', options: [], accept: '' }, NEVER = { requirements: { goal: '', constraints: [], inputs: [], outputs: [] }, outputs: [] };
const CASE = { name: 'A short note', given: ['Launch day for the summer catalogue', 'Friendly'], must: ['Launch'], never: [], want: 'pass' };
export const FIRST = {
  result: 'draft', questions: [], cannot: [], left: ['Sending the post is not part of this workflow.'], name: 'Product note to post', summary: 'The note becomes a short post, code checks its length, and a person approves it.', notes: [], wanted: [],
  fields: [{ ...FIELD, name: 'Product note', kind: 'long' }, { ...FIELD, name: 'Tone', must: false }], cases: [CASE],
  requirements: { goal: 'A short post from a product note', constraints: ['At most 280 characters'], inputs: ['Product note', 'Tone'], outputs: ['Post'] },
  steps: [
    { ...STEP, name: 'Write the post', orders: 'Write one post of at most 280 characters from the product note, in the tone that was given. Use only what the note says.', thai: 'เขียนโพสต์สั้นจากบันทึก' },
    { ...STEP, name: 'Check the length', kind: 'check', from: 'answer', rules: [{ rule: 'length', words: [], max: 280, text: '' }] },
    { ...STEP, name: 'Approve the post', kind: 'gate' },
  ],
  outputs: [{ id: 'post', name: 'Post', kind: 'text', from: 'answer' }],
};
export const CHANGE = {
  result: 'change', say: 'A check for banned words now stands after the length check.', questions: [], cannot: [], wanted: [],
  ops: [{ op: 'add-step', target: '', after: 's2', step: { ...STEP, name: 'Check banned words', kind: 'check', from: 'answer', rules: [{ rule: 'banned', words: ['guarantee', 'cheapest'], max: 0, text: '' }] }, field: FIELD, case: CASE, ...NEVER }],
};
/** its check reads a step that is not there */
export const BROKEN = { ...FIRST, steps: [FIRST.steps[0], { ...FIRST.steps[1], from: 'fact:nothing-gives-this' }, FIRST.steps[2]] };
