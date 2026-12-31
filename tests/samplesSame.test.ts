// The sample projects are whole: every one opens, and what its things point at is there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadProject, PROJECT_ID } from '../server/project.ts';
import { readFile, walk } from '../server/projectParts.ts';
import { listSamples } from '../server/samples.ts';

const samples = listSamples().map((s) => ({ ...s, project: loadProject(path.dirname(s.dir), s.id, true) }));
const value = (s: typeof samples[number], file: string) => readFile(s.project, file)?.value as any;

test('every sample is a project the app opens whole: a good name, nothing broken, nothing unknown', () => {
  assert.deepEqual(samples.map((s) => s.id).sort(), ['banner-maker', 'card-maker', 'clinic-faq', 'clip-maker', 'customer-reply', 'lesson-cut', 'picture-set', 'product-banner', 'repair-booking', 'staff-leave', 'vase-clip']);
  for (const s of samples) {
    const found = walk(s.project);
    assert.match(s.id, PROJECT_ID);
    assert.deepEqual([found.links, found.unknown, found.files.filter((f) => readFile(s.project, f)?.reason)], [[], [], []], s.id);
    assert.deepEqual(value(s, 'project.json').sample, { id: s.id, version: s.version }, 'it says that it is a sample');
  }
});

test('a ref is found in its own project, or among what a press of its story brings', () => {
  const refOf = (t: any) => `${['skill', 'tool', 'harness'].includes(t.kind) ? '' : `${t.kind}:`}${t.id}@${t.version}`, refs = (x: any): string[] => (typeof x === 'string' ? (/^[a-z][a-z0-9:-]*@\d+$/.test(x) ? [x] : []) : x && typeof x === 'object' ? Object.values(x).flatMap(refs) : []);
  for (const s of samples) {
    const own = walk(s.project, ['things']).files.filter((f) => f.startsWith('things/')).map((f) => value(s, f)), here = new Set([...own, ...(value(s, 'demo/planned.json')?.things ?? [])].map(refOf));
    assert.deepEqual([...new Set(own.flatMap((t) => refs(t.spec).concat(t.needs)).filter((r) => /@\d+$/.test(r) && !here.has(r)))], [], s.id);
  }
});
