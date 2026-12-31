// The contract of every step of the demo drafts (workflow/contract.js says what the fields mean). The video one is also what the
// Architect writes from the sample Skill in a new project (start/draft.js), so the two never drift apart. Made-up content only.
const r = (kind, id, version, section) => ({ kind, id, version, ...(section ? { section } : {}) });
const ev = (...rows) => rows.map(([name, type, required = true], i) => ({ id: String(i + 1), name, type, required }));
const ck = (step, ...rows) => rows.map(([text, critical, more = {}], i) => ({ id: `${step}.c${i + 1}`, v: 1, text, critical, ...more }));

// the rules of the sample Skill, word for word (fixtures/sampleSkill.js), so that a check can say which one it carries
export const RULES = {
  spans: 'Never cut inside a protected span: product names, prices, promotion dates and legal lines.',
  order: 'Do not change the order of sentences.',
  take: 'A take is "bad" only when a better take of the same line exists.',
  send: 'You must send every cut that touches a protected span to a person for review.',
  price: 'Never cut within 300 ms before a price is spoken: the host breathes there on purpose.',
  take2: 'A take is "bad" only when a better take of the same line exists; when two takes are equally clean, keep the later one.',
};

export function videoContract(skill, { v2 = false, who = 'The reviewer' } = {}) {
  return {
    takes: { skill: { ...skill, section: 'rules' }, capability: 'Listen to the source video', evidence: ev(['Every take heard, with its times', 'ranges'], ['Which take stays, and why', 'output']), onFail: 'ask',
      checks: ck('takes', ['A take is cut only when a better one of the same line exists', false, { rule: RULES.take, evaluator: 'gone' }], ['The sentences stay in their order', true, { rule: RULES.order, evaluator: 'playback' }]) },
    protect: { skill: { ...skill, section: 'rules' }, evidence: ev(['Every span with its start and end time', 'ranges'], ['The reason of each span', 'output']), onFail: 'ask',
      checks: ck('protect', ['No cut touches what has to stay', true, { rule: RULES.spans, evaluator: 'spans' }], ...(v2 ? [['The pause before a price stays whole', true, { rule: RULES.price, evaluator: 'spans' }]] : [])) },
    detect: { skill: { ...skill, section: 'steps' }, capability: 'Find filler words and silences', evidence: ev(['Each cut with start, end and reason', 'ranges']), onFail: 'retry', retries: 1,
      checks: ck('detect', ['Fillers and wrong takes are in the list', false, { evaluator: 'gone' }]) },
    cutlist: { evidence: ev(['The cut list, in order', 'cutlist']) },
    validate: { capability: 'Measure how far a cut overlaps a span', evidence: ev(['Overlap in ms for every cut', 'technical']) },
    review: { evidence: ev(['The cuts sent to review', 'output']), checks: ck('review', ['Every cut that touches a protected span is sent to a person', true, { rule: RULES.send, evaluator: 'spans' }]) },
    render: { capability: 'Render a video by a cut list, for example with FFmpeg', evidence: ev(['The rendered clip', 'clip'], ['The cut list as applied', 'cutlist'], ['Length, black frames and audio jumps', 'technical']), onMissing: 'stop', onFail: 'retry', retries: 1 },
    qa: { reads: ['cutlist', 'technical'], checks: ck('qa', ['The reported length matches the cut list', false, { evaluator: 'length' }], ['No cut runs past the end of the video', false]) },
    approve: { approvalFor: 'the cut video before export', evidence: [{ id: '1', name: `${who}’s decision, with its time`, type: 'review', required: true }] },
    export: { executor: 'external', evidence: ev(['The video file', 'clip'], ['cut-list.json', 'cutlist']) },
  };
}

const video = videoContract(r('skill', 'video-wording-cleanup', '1'), { v2: true, who: 'Napat' });
video.takes.brain = [r('brain', 'protected-pauses', '2'), r('brain', 'editing-decisions', '1')];
video.protect.brain = [r('brain', 'protected-pauses', '2')];

const done = (name) => ({ executor: 'external', evidence: ev([name, 'output']) });
export const contracts = {
  'g-video': video,
  'g-course': {
    rules: { reads: [], checks: ck('rules', ['The title is 12–60 characters long', true], ['No word is in capitals only', false], ['The level in the title is the level of the card', true]) },
    tone: { ...done('The judgement, with one better title when it fails'), checks: ck('tone', ['A learner understands the title at once', false]) }, report: done('The QA report'),
  },
  'g-alt': { describe: { ...done('Both texts'), capability: 'Look at a photo', checks: ck('describe', ['Each text is under 125 characters', true, { evaluator: 'chars' }]) }, alt: done('Alt text, Thai and English') },
  'g-showroom': { reply: done('The confirmation'), out: done('The message') },
  'g-remind': { write: { ...done('The SMS text'), brain: [r('brain', 'clinic-privacy', '1')] }, check: { reads: ['output'], brain: [r('brain', 'clinic-privacy', '1')], checks: ck('check', ['No condition, test or medicine is named', true]) }, sms: done('The SMS text to send') },
  'g-labsum': { sum: { ...done('The summary'), capability: 'Read a PDF', brain: [r('brain', 'clinic-privacy', '1')] }, note: done('The note for the doctor') },
};
