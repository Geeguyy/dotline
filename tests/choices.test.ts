// The words of a choice may change, its code does not: a job that runs, the test cases and a script of this machine all go by the code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { frames, join, localApp, NO_BOX, PROJECT } from './fakes/local.ts';

const GLAZE = { options: [['celadon', 'เขียวศิลาดล'], ['white', 'ขาวครีม'], ['clay', 'ดินเผา']] };
test('a rename while a job runs: that job goes on, a new job of the new version works, and the script is given the same code', { skip: NO_BOX }, async () => {
  const x = await localApp({ allow: false, scripts: [frames({ in: { glaze: 'word' } }, ['--ms', '120', '{input.glaze}']), { ...join(), args: ['{work}', '{out}'] }, { id: 'say', name: 'บอกสี', about: 'เขียนสี', file: 'say.sh', runner: 'sh', in: { glaze: 'word' }, args: ['{input.glaze}', '{out}'], out: { file: 'glaze.txt', kind: 'file' } }] });
  try {
    fs.writeFileSync(path.join(x.at, PROJECT, 'local', 'say.sh'), 'case "$1" in white|celadon|clay) echo "$1" > "$2/glaze.txt";; *) echo "KeyError: $1"; exit 1;; esac\n'); await x.allowAll();
    const staff = (await x.app.login('staff')).in(PROJECT), builder = (await x.app.login('builder')).in(PROJECT), dir = path.join(x.at, PROJECT, 'draft');
    const put = (name: string, value: object) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(value)); }, form = (options: any) => put('form', { formatVersion: 1, fields: [{ id: 'glaze', name: 'สีเคลือบ', kind: 'choice', must: true, options }] });
    const s = (id: string, name: string, more: object) => ({ id, name, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
    put('flow', { formatVersion: 1, steps: [s('frames', 'ทำภาพ', { who: 'machine', script: 'frames' }), s('say', 'บอกสี', { who: 'machine', script: 'say' }), s('ok', 'ดู', { who: 'person', kind: 'gate', to: { who: 'sender' } })] });
    put('cases', { formatVersion: 1, cases: [{ id: 'C-1', name: 'ก', given: 'ขาวครีม', input: { glaze: 'white' }, expect: 'บอกสี', want: 'pass' }] });
    const use = async () => { const t = (await builder.post('/api/draft/test', {})).data; assert.equal(t.right, t.total, JSON.stringify(t.results)); const v = (await builder.post('/api/draft/publish', { why: 'ก' })).data.version; x.live(v); return v; };
    form(GLAZE.options); await use();
    const one = (await staff.post('/api/jobs', { app: 'main', input: { glaze: 'white' } })).data.id;
    await x.until(() => x.tasks(one)[0]?.unit_done >= 1);
    form(GLAZE.options.map(([code, words]) => [code, code === 'white' ? 'ขาวนวล' : words])); const v3 = await use(); // the case was not touched
    const two = (await staff.post('/api/jobs', { app: 'main', input: { glaze: 'white' } })).data.id;
    await x.settle();
    const gave = (job: string) => fs.readFileSync(path.join(x.app.temp, 'data', 'outputs', job, 'glaze.txt'), 'utf8').trim();
    assert.deepEqual([one, two].map((j) => [x.state(j).state, gave(j)]), [['waiting', 'white'], ['waiting', 'white']], x.state(two).error ?? '');
    const said = async (j: string) => (await staff.get(`/api/jobs/${j}`)).data.message; assert.deepEqual([v3, await said(one), await said(two)], ['v3', 'ขาวครีม', 'ขาวนวล']);
  } finally { await x.stop(); }
});
