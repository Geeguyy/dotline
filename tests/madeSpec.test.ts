// The shape of a made tool (server/made/spec.ts): what is read, what is refused in words, and what the print covers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { forEvaluator, printOf, refOf, specOf, testsPrint } from '../server/made/spec.ts';

const base = () => ({ form: 'touchstone.tool/1', id: 'count-words', version: 1, name: 'Count words', purpose: 'Counts the words of a text.',
  inputs: [{ id: 'text', name: 'Text', about: '', must: true, kind: 'text' }], outputs: [{ id: 'count', name: 'Count', about: '', kind: 'number' }],
  language: 'python', runtime: '3.12.8', programs: [], packages: [], limits: { seconds: 10, memoryMb: 256, outMb: 10 },
  code: 'def run(inputs, files, out):\n    return {"count": len(inputs["text"].split())}\n',
  tests: [{ id: 'one', name: 'two words', by: 'builder', given: { text: 'a b' }, expect: [{ of: 'count', is: 'equals', value: 2 }] }] });

test('a whole spec is read as it was written', () => {
  const r = specOf(base());
  assert.equal(r.wrong, null);
  assert.equal(r.spec?.limits.seconds, 10);
});
test('what is not allowed is refused in Thai, naming the part', () => {
  const cases: [Record<string, unknown>, string, RegExp][] = [
    [{ packages: ['numpy'] }, 'packages', /แพ็กเกจ/],
    [{ programs: [{ name: 'curl', version: '8' }] }, 'programs', /ffmpeg/],
    [{ limits: { seconds: 601 } }, 'limits', /600/],
    [{ limits: { memoryMb: 4096 } }, 'limits', /2048/],
    [{ language: 'node' }, 'language', /Python/],
    [{ id: 'Bad Id' }, 'id', /a-z/],
    [{ code: 'print(1)' }, 'code', /def run/],
    [{ outputs: [] }, 'outputs', /อย่างน้อย/],
    [{ tests: [{ id: 'x', given: { nothing: 1 }, expect: [{ of: 'count', is: 'equals', value: 1 }] }] }, 'tests', /ไม่มีช่องรับ/],
    [{ tests: [{ id: 'x', given: {}, expect: [{ of: 'count', is: 'fails' }] }] }, 'tests', /fails/],
  ];
  for (const [change, field, words] of cases) {
    const r = specOf({ ...base(), ...change });
    assert.equal(r.spec, null, JSON.stringify(change));
    if (r.wrong !== null) { assert.equal(r.field, field); assert.match(r.wrong, words); }
  }
});
test('a proposal may come without code', () => {
  const { code: _c, ...p } = base();
  assert.equal(specOf(p, 'may').wrong, null);
  assert.notEqual(specOf(p, 'must').wrong, null);
});
test('the print covers code, runtime and programs, not tests or the version number', () => {
  const a = printOf(base() as never);
  assert.equal(printOf({ ...base(), tests: [], version: 7 } as never), a);
  assert.notEqual(printOf({ ...base(), code: base().code + '#\n' } as never), a);
  assert.notEqual(printOf({ ...base(), runtime: '3.12.9' } as never), a);
  assert.notEqual(printOf({ ...base(), programs: [{ name: 'ffmpeg', version: '7.1' }] } as never), a);
  assert.notEqual(testsPrint(base().tests as never), testsPrint([]));
});
test('a step names one version, never latest; the evaluator never reads code or tests', () => {
  assert.deepEqual(refOf('made:count-words@2'), { id: 'count-words', version: 2 });
  for (const bad of ['made:count-words', 'made:count-words@latest', 'made:count-words@0', 'count-words@1']) assert.equal(refOf(bad), null);
  const seen = forEvaluator(base() as never) as Record<string, unknown>;
  assert.equal('code' in seen, false); assert.equal('tests' in seen, false);
});
