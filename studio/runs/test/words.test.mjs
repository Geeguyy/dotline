import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWords, EXECUTIONS, VERDICTS } from '../words.js';
import { STATES } from '../../testing/session.js';
import { seed } from '../../fixtures/index.js';
import { rowsOf } from '../../testing/results.js';
import { w } from '../../words.js';

test('every state of every record has one execution word, and a verdict beside it', () => {
  for (const s of [...STATES, 'done', 'found', 'none', 'restricted', 'conflict']) for (const v of [...VERDICTS, null]) {
    const x = runWords(s, v);
    assert.ok(EXECUTIONS.includes(x.execution) && VERDICTS.includes(x.verdict), `${s}/${v}`);
  }
  assert.throws(() => runWords('new state'));
  for (const k of EXECUTIONS) for (const e of ['', '.tip']) assert.notEqual(w(`run.execution.${k}${e}`), `run.execution.${k}${e}`);
  for (const k of VERDICTS) for (const e of ['', '.tip']) assert.notEqual(w(`run.verdict.${k}${e}`), `run.verdict.${k}${e}`);
});
test('the two are never mixed: a stopped run is Cancelled and Blocked, a failed check ends the wait', () => {
  assert.deepEqual(runWords('stopped', 'blocked'), { execution: 'cancelled', verdict: 'blocked' });
  assert.deepEqual(runWords('review', 'fail'), { execution: 'complete', verdict: 'fail' });
  assert.deepEqual(runWords('review', { result: 'blocked' }), { execution: 'waiting', verdict: 'blocked' });
  assert.deepEqual(runWords('done'), { execution: 'complete', verdict: 'open' });
  const d = seed(Date.now()), r = rowsOf(d, 'video').find((x) => x.id === 'TEST-005');
  assert.deepEqual(runWords(r.state, r.verdict), { execution: 'cancelled', verdict: 'blocked' });
});
