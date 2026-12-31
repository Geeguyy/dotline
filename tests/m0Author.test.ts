// The limits the code holds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import '../server/app.ts'; // first: the parts of the server are loaded in the order the app loads them
import { KINDS } from '../server/steps/kinds.ts';

test('the limits that are said are held by the code: the tries, the time of an AI, the rounds and the length of a message', () => {
  const holds: Record<string, RegExp> = { 'server/queue.ts': /MAX_TRIES[\s\S]*aiTimeoutMs/, 'server/jobDecide.ts': /roundLimit/, 'server/steps/kinds.ts': /export const KINDS/, 'server/jobs.ts': /length > MAX_MESSAGE/ };
  for (const [file, has] of Object.entries(holds)) assert.match(fs.readFileSync(path.join(ROOT, file), 'utf8'), has, file);
  // the two stops, asked of the steps themselves: the gate waits for a person, and what is missing is asked for once
  const done = () => {}, rules = [{ when: ['แตก'], has: '\\d{6}', ask: 'เลขคำสั่งซื้ออะไรคะ' }], info = (answers: unknown[]) => KINDS['info-check']({ version: { config: { infoRules: rules } }, message: 'แจกันแตก', answers, done } as any, {} as any, {} as any);
  assert.equal((KINDS.gate({ done } as any, {} as any, { failed: 0 } as any) as any).wait, 'person');
  assert.deepEqual([info([]), info([{ question: 'q', answer: 'a' }])], [{ ask: ['เลขคำสั่งซื้ออะไรคะ'] }, undefined]);
  assert.match(fs.readFileSync(path.join(ROOT, 'server', 'engineer.ts'), 'utf8'), /limits: \{ aiTimeoutMs: context\.config\.aiTimeoutMs, tries: MAX_TRIES/);
});
