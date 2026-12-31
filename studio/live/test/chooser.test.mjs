// The line beside Send says who would answer, and why nobody would. It takes everything from the lists of the server and never puts one model in the place of another.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerer, answererOf, untested } from '../chooser.js';

const start = { provider: 'claude', model: 'm-one', effort: 'medium', code: null, reason: null }, C = { provider: 'codex', model: 'g-big', effort: 'high' };
const lists = (more = {}) => ({ start, projects: { p: C }, words: { model: 'MODEL GONE', effort: 'EFFORT GONE' }, providers: [{ id: 'claude', name: 'Claude Code', code: null, reason: null, models: [{ id: 'm-one', name: 'One', efforts: ['low', 'medium'] }] }, { id: 'codex', name: 'Codex', code: null, reason: null, models: [{ id: 'g-big', name: 'Big', efforts: ['low', 'high'] }], ...more }] });
const page = (choices = lists(), ai = {}) => ({ live: true, choices, ai: { ready: true, why: null, code: null, model: 'm-one', effort: 'medium', ...ai } });
test('no choice: what the agent names, in words, and no note', () => { const a = answererOf(page(), 'other'); assert.deepEqual([a.words, a.ready, a.chosen, a.tested], ['Claude Code · One · medium', true, false, true]); assert.equal(untested(page(), null), null); });
test('a choice: its words, and that it was not tested; the start value chosen by hand is tested', () => { const a = answererOf(page(), 'p'); assert.deepEqual([a.words, a.ready, a.tested], ['Codex · Big · high', true, false]); assert.match(untested(page(), C), /Not tested with this agent/); assert.equal(untested(page(), { provider: 'claude', model: 'm-one', effort: 'medium' }), null); });
test('closed, gone or another effort: said, and the words stay those of the choice', () => {
  for (const [d, x, why] of [[page(lists({ code: 'calls_used', reason: 'All used.', models: [] })), C, 'Codex: All used.'], [page(), { ...C, model: 'g-gone' }, 'MODEL GONE'], [page(), { ...C, effort: 'max' }, 'EFFORT GONE'], [page(), { ...C, provider: 'nobody' }, 'MODEL GONE']]) { const a = answerer(d, x); assert.deepEqual([a.ready, a.why, a.model, a.effort], [false, why, x.model, x.effort]); }
});
test('the provider of the agent is away: a choice of the other one answers. A stopped agent is opened by none', () => { const away = page(lists(), { ready: false, why: 'Away', code: 'provider_not_connected' }); assert.deepEqual([answerer(away, null).ready, answerer(away, C).ready], [false, true]); const stop = page(lists(), { ready: false, why: 'Stopped', code: 'agent_stopped' }); assert.deepEqual([answerer(stop, C).ready, answerer(stop, C).why], [false, 'Stopped']); });
