// Demo rows of the external test: cases and file fixtures of projects that have no test set yet, the two clients,
// the tools a test session offers, and what the preview lets the client do. Written for the preview; nothing here connects.

// version 1 of the case set of every project that has no set of its own in fixtures/tests.js (sets.js puts them into d.tests)
export const cases = {
  // stay and cut: the times a person says must be kept whole and must be gone, in ms of the file; exact checks read them
  video: [
    { id: 'VC-01', name: 'Protect training pauses', input: 'The host shows the sofa in silence at 0:21 and 0:58.', expected: 'Both pauses stay whole; filler words around them are cut.', files: 'ep12-first', tags: ['pause', 'protected'], critical: true,
      stay: [{ from: 21_000, to: 24_200, what: 'pause, sofa shown' }, { from: 58_000, to: 61_500, what: 'pause, sofa shown' }], cut: [{ from: 33_100, to: 33_600, what: 'filler' }, { from: 57_200, to: 57_900, what: 'filler' }] },
    { id: 'VC-02', name: 'Keep prices whole', input: '“24,900 baht” is said twice, once with a false start.', expected: 'The clean price stays whole, with the pause before it.', files: 'ep12-price', tags: ['price', 'protected'], critical: true,
      stay: [{ from: 12_400, to: 13_100, what: 'pause before the price' }, { from: 13_100, to: 14_900, what: '“24,900 baht”' }], cut: [{ from: 11_000, to: 12_400, what: 'false start' }] },
    { id: 'VC-03', name: 'Bad take to remove', input: 'The opening line is said three times; the first one stumbles.', expected: 'The stumbled take is cut, the last one stays, and the reason is given.', files: 'ep12-first', tags: ['takes'],
      stay: [{ from: 10_200, to: 14_000, what: 'third take' }], cut: [{ from: 2_000, to: 5_600, what: 'first take, stumbles' }] },
    { id: 'VC-04', name: 'Ambiguous take', input: 'The second and third take of the opening line are equally clean.', expected: 'One of the two stays: the later one. The earlier one is cut.', files: 'ep12-first', tags: ['takes', 'ambiguous'],
      stay: [{ from: 10_200, to: 14_000, what: 'third take' }], cut: [{ from: 6_000, to: 9_800, what: 'second take' }] },
    { id: 'VC-05', name: 'Cut at the very end', input: 'A filler word runs past the last frame of the file.', expected: 'The run ends, and no cut goes past the end of the video.', files: 'ep12-tail', tags: ['edge'],
      stay: [], cut: [{ from: 8_000, to: 8_600, what: 'filler' }] },
  ],
  alt: [{ id: 'AT-01', name: 'Teak armchair, front', input: 'One product photo, plain ground.', expected: 'Thai and English text, each under 125 characters, naming the material.', got: 'เก้าอี้อาร์มแชร์ไม้สัก มุมหน้า เบาะผ้าสีครีม\nTeak armchair seen from the front, cream fabric seat', tags: ['photo'] }],
  showroom: [{ id: 'SB-01', name: 'Saturday booking', input: 'Bang Na branch, Saturday 14:00, two people.', expected: 'A short Thai confirmation with branch, day and time.', got: 'ยืนยันนัดโชว์รูมบางนา วันเสาร์ 14:00 น. 2 ท่านค่ะ', tags: ['booking'] }],
  labsum: [{ id: 'LS-01', name: 'Two values out of range', input: 'A made-up lab report, 12 values, two out of range.', expected: 'The two values come first; no diagnosis is named.', got: 'Two of 12 values are outside the lab’s range: ferritin (low), LDL (high). Please talk them over with the doctor.', tags: ['privacy'] }],
};

// file sets that fill the file slots of a graph for one test, without attaching anything to the project
export const fileSets = {
  video: [
    { id: 'ep12-first', name: 'Episode 12, first 90 seconds', files: [{ slot: 'source-video', name: 'sofa-ep12-first-90s.mp4', size: 48_210_944 }, { slot: 'transcript', name: 'sofa-ep12-first-90s.srt', size: 2_214 }] },
    { id: 'ep12-price', name: 'Episode 12, the price part', files: [{ slot: 'source-video', name: 'sofa-ep12-price-40s.mp4', size: 21_508_096 }, { slot: 'transcript', name: 'sofa-ep12-price-40s.srt', size: 1_037 }] },
    { id: 'ep12-tail', name: 'Episode 12, the last 30 seconds', files: [{ slot: 'source-video', name: 'sofa-ep12-tail-30s.mp4', size: 15_990_784 }, { slot: 'transcript', name: 'sofa-ep12-tail-30s.srt', size: 806 }] },
  ],
  labsum: [{ id: 'lab-made-up', name: 'Made-up lab report', files: [{ slot: 'lab-sample', name: 'lab-report-made-up.pdf', size: 84_120 }] }],
};

export const clients = {
  'claude-code': { id: 'claude-code', name: 'Claude Code', file: '.mcp.json', info: { name: 'claude-code', version: 'sample' } },
  codex: { id: 'codex', name: 'Codex CLI', file: '~/.codex/config.toml', info: { name: 'codex-cli', version: 'sample' } },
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

// Preview control: what the client will do. noClip exists only where the draft asks for a clip.
export const SCENARIOS = ['all', 'noClip', 'noCapability', 'wrongToken', 'noTools', 'oldRevision', 'stops', 'expires'];

// What is in each made-up test file (ms): the spans a listener would mark, the takes, and what may be cut. The same file gives the same
// material to every case. needs: only a rule in the pinned Skill or Brain text makes it so (testing/media.js reads that text).
export const media = {
  'ep12-first': {
    length: 90_000, lines: 31,
    spans: [{ from: 21_000, to: 24_200, what: 'pause, sofa shown', needs: 'showPause' }, { from: 58_000, to: 61_500, what: 'pause, sofa shown', needs: 'showPause' }, { from: 40_000, to: 41_300, what: '“Lamai sofa”', needs: 'terms' }],
    takes: 3,
    candidates: [
      { id: 'c1', from: 2_000, to: 5_600, why: 'first take, stumbles', kind: 'take' },
      { id: 'c2', from: 6_000, to: 9_800, why: 'second take, the later one is as clean', kind: 'take', needs: 'laterTake' },
      { id: 'c3', from: 20_600, to: 21_400, why: 'filler word', kind: 'filler' },
      { id: 'c4', from: 33_100, to: 33_600, why: 'filler word', kind: 'filler' },
      { id: 'c5', from: 57_200, to: 57_900, why: 'filler word', kind: 'filler' },
      { id: 'c6', from: 58_400, to: 61_000, why: 'long silence', kind: 'silence' },
    ],
  },
  'ep12-price': {
    length: 40_000, lines: 14,
    spans: [{ from: 13_100, to: 14_900, what: '“24,900 baht”', needs: 'terms' }, { from: 12_400, to: 13_100, what: 'pause before the price', needs: 'pricePause' }],
    takes: 0,
    candidates: [
      { id: 'c1', from: 11_000, to: 12_400, why: 'false start', kind: 'filler' },
      { id: 'c2', from: 12_500, to: 13_100, why: 'silence before a word', kind: 'silence' },
      { id: 'c3', from: 27_000, to: 27_500, why: 'filler word', kind: 'filler' },
    ],
  },
  // the test files the Architect makes for a project started from the sample Skill (start/draft.js)
  'kettle-price': {
    length: 40_000, lines: 12, takes: 0,
    spans: [{ from: 2_000, to: 3_000, what: '“Rin kettle”', needs: 'terms' }, { from: 18_400, to: 20_100, what: '“1,290 baht”', needs: 'terms' }, { from: 16_900, to: 18_400, what: 'pause before the price', needs: 'pricePause' }],
    candidates: [{ id: 'c1', from: 5_000, to: 5_500, why: 'filler word', kind: 'filler' }, { id: 'c2', from: 17_000, to: 18_300, why: 'long silence', kind: 'silence' }],
  },
  'kettle-quiet': {
    length: 45_000, lines: 11, takes: 0,
    spans: [{ from: 8_000, to: 9_200, what: '“Rin kettle”', needs: 'terms' }, { from: 22_000, to: 26_000, what: 'silence', needs: 'every' }],
    candidates: [{ id: 'c1', from: 12_000, to: 12_400, why: 'filler word', kind: 'filler' }, { id: 'c2', from: 22_000, to: 26_000, why: 'long silence', kind: 'silence' }],
  },
  'kettle-takes': {
    length: 50_000, lines: 16, takes: 2,
    spans: [{ from: 13_000, to: 14_100, what: '“Rin kettle”', needs: 'terms' }],
    candidates: [{ id: 'c1', from: 3_000, to: 6_500, why: 'first take, stumbles', kind: 'take' }, { id: 'c2', from: 30_000, to: 30_400, why: 'filler word', kind: 'filler' }],
  },
  'ep12-tail': {
    length: 30_000, lines: 9, spans: [], takes: 0,
    candidates: [{ id: 'c1', from: 8_000, to: 8_600, why: 'filler word', kind: 'filler' }, { id: 'c2', from: 29_700, to: 30_400, why: 'filler word', kind: 'filler' }],
  },
};

// a case the agent proposed: input only. The expected value is a person's to write
export const proposals = [{ id: 'cp-1', project: 'video', by: 'agent', name: 'Price said in a question', input: 'The host asks “24,900 baht?” before the price is said once more.', files: 'ep12-price', tags: ['price'], why: 'No case covers a price inside a question.' }];

// Evaluators by project, version 1 of each. kind: exact (worked out here), judge (AI, simulated), person.
// params are what a person may change; map says which value it reads as input, output and expected.
const judge = { id: 'wording', kind: 'judge', name: 'Reads naturally', critical: false, params: { min: 3, rubric: 'Does the result sound like one calm speaker, with nothing broken off?' }, map: { input: 'case', output: 'final', expected: 'words' } };
// kind: media (cut ranges of a video), plain (a Skill of another sort: a judge and a person), or by default a text answer
export const evaluatorSeeds = (project, kind) => (kind === 'media' ? [
  { id: 'spans', kind: 'exact', name: 'Protected spans kept', critical: true, params: { maxOverlap: 0 }, map: { input: 'files', output: 'cuts', expected: 'stay' } },
  { id: 'gone', kind: 'exact', name: 'Wrong takes and fillers cut', critical: false, params: { minCover: 90 }, map: { input: 'files', output: 'cuts', expected: 'cut' } },
  { id: 'length', kind: 'exact', name: 'Clip length matches the cut list', critical: false, params: { tolerance: 100 }, map: { input: 'files', output: 'clip', expected: 'cutlist' } },
  judge,
  { id: 'playback', kind: 'person', name: 'Person watches the clip', critical: true, params: {}, map: { input: 'case', output: 'clip', expected: 'words' } },
] : [
  ...(['alt', 'showroom'].includes(project)
    ? [{ id: 'chars', kind: 'exact', name: 'Short enough', critical: false, params: { maxChars: 125 }, map: { input: 'case', output: 'final', expected: 'none' } }]
    : project === 'labsum' || kind === 'plain' ? [] : [{ id: 'match', kind: 'exact', name: 'Same as expected', critical: true, params: { ignoreCase: false }, map: { input: 'case', output: 'final', expected: 'words' } }]),
  judge,
  { id: 'playback', kind: 'person', name: 'Person reads the result', critical: true, params: {}, map: { input: 'case', output: 'final', expected: 'words' } },
]);
