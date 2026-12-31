// The two things said of a run, never mixed. Execution: how far it went. Verdict: what was judged of it. One function for every kind
// of record, so a run reads the same in Testing, Runs, Overview, Project Brain and Compare. No DOM; the marks are in runs/marks.js.
export const EXECUTIONS = ['running', 'waiting', 'complete', 'incomplete', 'cancelled', 'expired', 'failed'];
export const VERDICTS = ['pass', 'fail', 'blocked', 'open']; // open is said "Not judged"

const HOW = {
  running: 'running', connected: 'running', receiving: 'running', // the client is at work
  waiting: 'waiting', review: 'waiting', // for a client, or for a person
  complete: 'complete', done: 'complete', pass: 'complete', fail: 'complete', found: 'complete', none: 'complete', restricted: 'complete', conflict: 'complete',
  incomplete: 'incomplete',
  stopped: 'cancelled', cancelled: 'cancelled', revoked: 'cancelled', // a person ended it
  expired: 'expired', failed: 'failed',
};
// state: the record's own state. verdict: 'pass' | 'fail' | 'blocked' | 'open', or the verdict object of testing/evaluate.js, or nothing
export function runWords(state, verdict = null) {
  const said = typeof verdict === 'object' ? verdict?.result : verdict;
  const v = VERDICTS.includes(said) ? said : 'open';
  const x = HOW[state];
  if (!x) throw new Error(`runWords: no word for the state "${state}"`);
  // a run that an exact check has failed waits for nobody
  return { execution: state === 'review' && v === 'fail' ? 'complete' : x, verdict: v };
}
