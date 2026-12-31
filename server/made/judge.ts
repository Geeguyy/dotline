// The judge of tests: code only, no AI gives a mark. A test gives values (and files the app makes itself with ffmpeg in the same box), the tool runs in the box, and each expectation
// is looked at by code: equals · contains · near · fails · exists · seconds (the length of a video or a sound, measured by ffprobe in the box).
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import { dropWork, newWork, runProgram, runTool, type Result, type Value } from './run.ts';
import { isFileKind, type Expect, type Make, type Test, type ToolSpec } from './spec.ts';

export type Judged = { test: string; passed: boolean; got: string; expected: string; ms: number; result: Result | null };
type Place = Pick<Config, 'dataDir' | 'madeTools'>;

const isMake = (v: unknown): v is Make => Boolean(v) && typeof v === 'object' && ['video', 'sound'].includes((v as Make).make);
/** a file for a test, made by ffmpeg: a test pattern with a tone (video), or a tone (sound) */
export async function make(config: Place, m: Make, into: ReturnType<typeof newWork>, name: string): Promise<string | { wrong: string }> {
  const s = Math.min(60, Math.max(0.1, m.seconds)), w = m.width ?? 160, h = m.height ?? 90, r = m.rate ?? 25;
  const file = path.join(into.out, `${name}.${m.make === 'video' ? 'mp4' : 'wav'}`);
  const args = m.make === 'video'
    ? ['-hide_banner', '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=duration=${s}:size=${w}x${h}:rate=${r}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${s}`, '-shortest', '-pix_fmt', 'yuv420p', '-y', file]
    : ['-hide_banner', '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${s}`, '-y', file];
  const done = await runProgram(config, into, 'ffmpeg', args, []);
  return done.ok && fs.existsSync(file) ? file : { wrong: `สร้างไฟล์${m.make === 'video' ? 'วิดีโอ' : 'เสียง'}สำหรับทดสอบไม่ได้: ${done.error ?? ''}` };
}
/** how long a video or a sound is, in seconds, by ffprobe in the box; null: it cannot say */
export async function secondsOf(config: Place, file: string): Promise<number | null> {
  const work = newWork(config);
  try {
    const done = await runProgram(config, work, 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], [path.dirname(file)], 30);
    const n = Number(done.stdout.trim());
    return done.ok && Number.isFinite(n) ? n : null;
  } finally { dropWork(work); }
}

const shown = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));
export const expectWords = (e: Expect): string => e.is === 'fails' ? `ต้องพัง${e.value ? ` โดยบอกว่า "${shown(e.value)}"` : ''}` : e.is === 'exists' ? `${e.of} ต้องมี` : e.is === 'near' ? `${e.of} ใกล้ ${shown(e.value)}${e.within !== undefined ? ` (±${e.within})` : ''}` : e.is === 'seconds' ? `${e.of} ยาว ${shown(e.value)} วินาที (±${e.within ?? 0.1})` : e.is === 'contains' ? `${e.of} มีคำว่า "${shown(e.value)}"` : `${e.of} = ${shown(e.value)}`;

async function check(config: Place, e: Expect, r: Result): Promise<{ ok: boolean; got: string }> {
  if (e.of === 'error') {
    const plain = !r.ok && (r.ended === 'failed' || r.ended === 'refused'); // a run that was stopped for its time or memory did not fail plainly
    return { ok: plain && (e.value === undefined || e.value === '' || (r.error ?? '').toLowerCase().includes(String(e.value).toLowerCase())), got: r.ok ? 'ไม่พัง' : `พัง: ${r.error}` };
  }
  if (!r.ok) return { ok: false, got: `พัง: ${r.error}` };
  const v: Value | undefined = r.outputs[e.of], file = r.files[e.of];
  if (e.is === 'exists') return { ok: file ? file.bytes > 0 : v !== undefined && v !== null && v !== '', got: file ? `ไฟล์ ${file.name} ${file.bytes} ไบต์` : shown(v) };
  if (e.is === 'seconds') {
    if (!file) return { ok: false, got: 'ไม่มีไฟล์' };
    const s = await secondsOf(config, file.path);
    return { ok: s !== null && Math.abs(s - Number(e.value)) <= (e.within ?? 0.1), got: s === null ? 'วัดความยาวไม่ได้' : `${s.toFixed(2)} วินาที` };
  }
  if (e.is === 'near') return { ok: typeof v === 'number' && Math.abs(v - Number(e.value)) <= (e.within ?? 0), got: shown(v) };
  if (e.is === 'contains') return { ok: shown(v ?? '').includes(String(e.value)), got: shown(v) };
  return { ok: isDeepStrictEqual(v, e.value), got: shown(v) };
}

/** one test of a tool: its files made, the tool run, every expectation looked at. Nothing of it is left on the disk */
export async function judge(config: Place, spec: ToolSpec, test: Test): Promise<Judged> {
  const began = Date.now(), expected = test.expect.map(expectWords).join(' · '), files: Record<string, string> = {}, inputs: Record<string, Value> = {};
  const made = newWork(config);
  let result: Result | null = null;
  try {
    for (const [id, v] of Object.entries(test.given)) {
      const input = spec.inputs.find((i) => i.id === id);
      if (input && isFileKind(input.kind) && isMake(v)) {
        const file = await make(config, v, made, id);
        if (typeof file !== 'string') return { test: test.id, passed: false, got: file.wrong, expected, ms: Date.now() - began, result: null };
        files[id] = file;
      } else if (v !== null && v !== '' || !input || !isFileKind(input.kind)) inputs[id] = v as Value;
    }
    result = await runTool(config, spec, { inputs, files }, { keepWork: true });
    const said: string[] = [];
    let passed = true;
    for (const e of test.expect) { const c = await check(config, e, result); passed &&= c.ok; said.push(c.got); }
    return { test: test.id, passed, got: [...new Set(said)].join(' · ').slice(0, 2000), expected, ms: Date.now() - began, result };
  } finally {
    dropWork(made);
    if (result?.work) dropWork({ root: result.work });
  }
}
