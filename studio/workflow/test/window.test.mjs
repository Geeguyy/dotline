// "The last n days" is one window everywhere: today and the n - 1 calendar days before it (director, 29 Dec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../../fixtures/index.js';
import { runWindow, runsOf } from '../../model.js';

const at = (h, m) => { const t = new Date(); t.setHours(h, m, 0, 0); return t.getTime(); };
for (const [h, m] of [[0, 2], [12, 0], [23, 58]]) {
  test(`at ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} the window of the runs is whole calendar days, for 7 and 30 days`, () => {
    const d = seed(), now = at(h, m);
    for (const p of Object.values(d.projects).filter((x) => runsOf(d, x).length)) for (const days of [7, 30]) {
      const dates = new Set(Array.from({ length: days }, (_, i) => { const t = new Date(now); t.setDate(t.getDate() - i); return t.toDateString(); }));
      assert.deepEqual(runWindow(d, p, days, now).map((r) => r.id), runsOf(d, p).filter((r) => Date.parse(r.startedAt) <= now && dates.has(new Date(r.startedAt).toDateString())).map((r) => r.id), `${p.id} ${days} days`);
    }
  });
}
