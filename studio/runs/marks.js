// The marks of a run: its execution and its verdict, each with its one explanation on hover. Every page draws them from here.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { w } from '../words.js';
import { runWords } from './words.js';

const X = { running: ['pulse', 'accent'], waiting: ['clock', 'wait'], complete: ['check', ''], incomplete: ['warn', 'wait'], cancelled: ['stop', ''], expired: ['clock', ''], failed: ['fail', 'bad'] };
const V = { pass: ['ok', 'good'], fail: ['fail', 'bad'], blocked: ['block', 'wait'], open: ['todo', ''] };
const mark = (kind, word, [ic, tone], { class: cls = '', ...attrs } = {}) => h('span', { ...attrs, class: `chip ${tone} ${cls}`, [`data-${kind}`]: word, title: w(`run.${kind}.${word}.tip`) }, icon(ic), w(`run.${kind}.${word}`));

// one of the two, by its word; attrs go on the mark
export const executionMark = (word, attrs) => mark('execution', word, X[word], attrs);
export const verdictMark = (word, attrs) => mark('verdict', word, V[word], attrs);
// the execution in plain words, for a line of small print
export const executionText = (state, verdict) => { const x = runWords(state, verdict).execution; return h('span', { class: 'run-x', 'data-execution': x, title: w(`run.execution.${x}.tip`) }, w(`run.execution.${x}`)); };
// both, side by side: runMarks(state, verdict) from a record
export function runMarks(state, verdict) { const x = runWords(state, verdict); return h('span', { class: 'run-marks' }, executionMark(x.execution), verdictMark(x.verdict)); }
