// A made tool: a small Python program an agent wrote for one company, which runs only in the strict box (box.ts) and only once a person has said yes twice (CONTRACT-TOOLS.md).
// This file is the shape of it and nothing else: the types, reading a spec someone sent, its print, and the words of a refusal. Every other file of made/ and the agents (T2) import from here.
// Nothing here runs a program, opens a file or asks an AI.
import crypto from 'node:crypto';

export const FORM = 'touchstone.tool/1';
export const KINDS = ['text', 'number', 'json', 'video', 'sound', 'image', 'table'] as const;
export type Kind = (typeof KINDS)[number];
/** kinds that are a file: given to the code as a path to read, and returned as a name inside out */
export const FILE_KINDS: Kind[] = ['video', 'sound', 'image', 'table'];
export const isFileKind = (k: Kind): boolean => FILE_KINDS.includes(k);
export const PROGRAMS = ['ffmpeg', 'ffprobe'] as const;
export type ProgramName = (typeof PROGRAMS)[number];
export const MOST = { seconds: 600, memoryMb: 2048, outMb: 2048 } as const;
export const LEAST = { seconds: 1, memoryMb: 64, outMb: 1 } as const;
export const DEFAULT_LIMITS = { seconds: 60, memoryMb: 512, outMb: 256 } as const;

export type Input = { id: string; name: string; about: string; must: boolean; kind: Kind };
export type Output = { id: string; name: string; about: string; kind: Kind };
export type Program = { name: ProgramName; version: string };
export type Limits = { seconds: number; memoryMb: number; outMb: number };
/** a file the test makes itself, by ffmpeg (judge.ts make): a few seconds of colour or tone */
export type Make = { make: 'video' | 'sound'; seconds: number; width?: number; height?: number; rate?: number };
export type Given = Record<string, string | number | boolean | null | Make | unknown[] | Record<string, unknown>>;
export type ExpectIs = 'equals' | 'contains' | 'near' | 'fails' | 'exists' | 'seconds';
export const EXPECTS: ExpectIs[] = ['equals', 'contains', 'near', 'fails', 'exists', 'seconds'];
/** of: the id of an output, or 'error' (the run must fail: is 'fails', value words the error contains or nothing) · within: for near and seconds */
export type Expect = { of: string; is: ExpectIs; value?: unknown; within?: number };
export type By = 'builder' | 'evaluator' | 'person';
export type Test = { id: string; name: string; by: By; given: Given; expect: Expect[] };
export type ToolSpec = {
  form: typeof FORM; id: string; version: number; name: string; purpose: string;
  inputs: Input[]; outputs: Output[];
  language: 'python'; runtime: string; programs: Program[]; packages: string[];
  limits: Limits; code: string; tests: Test[];
};
/** what was proposed: everything but the code (and its tests may still be empty) */
export type Proposal = Omit<ToolSpec, 'code'> & { code?: string };

export type State = 'proposed' | 'building' | 'built' | 'tested' | 'registered' | 'off' | 'refused';
export const STATES: State[] = ['proposed', 'building', 'built', 'tested', 'registered', 'off', 'refused'];
export const STATE_WORDS: Record<State, string> = { proposed: 'เสนอแล้ว รอคนกดให้สร้าง', building: 'กำลังสร้างและลอง', built: 'สร้างแล้ว ยังทดสอบไม่ผ่านครบ', tested: 'ทดสอบผ่านครบ รอคนกดลงทะเบียน', registered: 'ลงทะเบียนแล้ว ใช้ในขั้นตอนได้', off: 'ปิดใช้แล้ว', refused: 'ไม่รับ' };
/** a row of the list (GET /api/made) */
export type Row = { id: string; name: string; purpose: string; version: number; state: State; print: string; passed: number; of: number; usedBy: string[]; simulated: boolean; why?: string };

/** how a step names one: made:<id>@<version>; no latest */
export type MadeRef = { id: string; version: number };
const REF = /^made:([a-z0-9][a-z0-9-]{0,39})@([1-9]\d{0,5})$/;
export const refOf = (tool: string | undefined): MadeRef | null => { const m = REF.exec(tool ?? ''); return m ? { id: m[1], version: Number(m[2]) } : null; };
export const isMadeRef = (tool: string | undefined): boolean => (tool ?? '').startsWith('made:');
export const refText = (r: MadeRef): string => `made:${r.id}@${r.version}`;

// ---------- the seam with the agents (T2 writes server/made/agents.ts, T1 calls it) ----------

/** the trace of a run of an app agent (appAgents/trace.ts), copied as a shape so that this file imports nothing */
export type TraceLike = { add: (s: Record<string, unknown> & { kind: string; name: string; evidence: string; state: string }) => number; end: (seq: number, patch: Record<string, unknown>) => void };
/** what went wrong in a run of a test, for the Builder's repair: what was given, expected and got */
export type Failure = { test: string; name: string; given: Given; expected: string; got: string };
export type WriteToolIn = { spec: Proposal; requirement: string; failures?: Failure[]; before?: string };
export type WriteToolOut = { code: string; tests: Test[]; simulated?: boolean };
export type WriteTestsIn = { spec: Omit<Proposal, 'code' | 'tests'>; requirement: string };
export type WriteTestsOut = { tests: Test[]; simulated?: boolean };
export type WriteTool = (context: unknown, asked: WriteToolIn, trace: TraceLike) => Promise<WriteToolOut>;
export type WriteTests = (context: unknown, asked: WriteTestsIn, trace: TraceLike) => Promise<WriteTestsOut>;
/** what the Evaluator may read: purpose, inputs, outputs and the requirement; never code nor the Builder's tests */
export const forEvaluator = (spec: Proposal): WriteTestsIn['spec'] => { const { code: _c, tests: _t, ...rest } = spec; return rest; };

// ---------- reading a spec ----------

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/, PART = /^[a-z][a-z0-9_]{0,39}$/, VERSION = /^\d{1,3}(\.\d{1,3}){1,3}[a-z0-9.+-]{0,20}$/i;
const isMap = (x: unknown): x is Record<string, any> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const words = (x: unknown, most: number): string => (typeof x === 'string' ? x.trim().slice(0, most) : '');
export const MOST_CODE = 200_000, MOST_TESTS = 60, MOST_PARTS = 20;

/** a refusal in words a person understands; field: which part of the spec it is about */
export type Wrong = { wrong: string; field: string };
export type Read<T> = { spec: T; wrong: null } | { spec: null; wrong: string; field: string };
const no = (wrong: string, field: string): { spec: null; wrong: string; field: string } => ({ spec: null, wrong, field });

function partsOf(raw: unknown, side: 'inputs' | 'outputs'): Input[] | Output[] | Wrong {
  const say = side === 'inputs' ? 'สิ่งที่รับเข้า (inputs)' : 'สิ่งที่ให้ออกมา (outputs)';
  if (!Array.isArray(raw)) return { wrong: `${say} ต้องเป็นรายการ`, field: side };
  if (side === 'outputs' && !raw.length) return { wrong: 'เครื่องมือต้องให้อะไรออกมาอย่างน้อยหนึ่งอย่าง (outputs)', field: side };
  if (raw.length > MOST_PARTS) return { wrong: `${say} มีได้ไม่เกิน ${MOST_PARTS} ช่อง`, field: side };
  const out: (Input | Output)[] = [];
  for (const [i, p] of raw.entries()) {
    const at = `${say} ช่องที่ ${i + 1}`;
    if (!isMap(p)) return { wrong: `${at} ต้องเป็นข้อมูลหนึ่งก้อน`, field: side };
    if (!PART.test(String(p.id ?? ''))) return { wrong: `${at}: รหัส (id) ใช้ได้เฉพาะ a-z 0-9 และ _ ขึ้นต้นด้วยตัวอักษร`, field: side };
    if (out.some((x) => x.id === p.id)) return { wrong: `${at}: รหัส ${p.id} ซ้ำ`, field: side };
    if (p.id === 'error') return { wrong: `${at}: ใช้รหัส error ไม่ได้ คำนี้แอปใช้บอกว่างานพัง`, field: side };
    if (!KINDS.includes(p.kind)) return { wrong: `${at}: ชนิด (kind) ต้องเป็น ${KINDS.join(' · ')}`, field: side };
    const name = words(p.name, 80) || p.id, about = words(p.about, 400);
    out.push(side === 'inputs' ? { id: p.id, name, about, must: p.must !== false, kind: p.kind } : { id: p.id, name, about, kind: p.kind });
  }
  return out as Input[] | Output[];
}

function limitsOf(raw: unknown): Limits | Wrong {
  const l = isMap(raw) ? raw : {}, out = { ...DEFAULT_LIMITS } as Limits;
  const say = { seconds: 'เวลา (วินาที)', memoryMb: 'หน่วยความจำ (MB)', outMb: 'ขนาดไฟล์ที่เขียนได้ (MB)' } as const;
  for (const k of ['seconds', 'memoryMb', 'outMb'] as const) {
    if (l[k] === undefined) continue;
    if (!Number.isInteger(l[k]) || l[k] < LEAST[k] || l[k] > MOST[k]) return { wrong: `ขีดจำกัด${say[k]} ต้องเป็นเลขเต็ม ${LEAST[k]} ถึง ${MOST[k]}`, field: 'limits' };
    out[k] = l[k];
  }
  return out;
}

function givenOf(raw: unknown, inputs: Input[], at: string): Given | Wrong {
  if (!isMap(raw)) return { wrong: `${at}: สิ่งที่ให้ (given) ต้องเป็นข้อมูลหนึ่งก้อน`, field: 'tests' };
  const out: Given = {};
  for (const [id, v] of Object.entries(raw)) {
    const input = inputs.find((x) => x.id === id);
    if (!input) return { wrong: `${at}: เครื่องมือไม่มีช่องรับ ${id.slice(0, 40)}`, field: 'tests' };
    if (isFileKind(input.kind) && v !== null && v !== '') {
      if (!isMap(v) || !['video', 'sound'].includes(v.make)) return { wrong: `${at}: ช่อง ${id} เป็นไฟล์ ในการทดสอบให้แอปสร้างเอง เช่น { "make": "video", "seconds": 3 }`, field: 'tests' };
      if (typeof v.seconds !== 'number' || !(v.seconds > 0) || v.seconds > 60) return { wrong: `${at}: ไฟล์ที่ให้แอปสร้างยาวได้ 0 ถึง 60 วินาที`, field: 'tests' };
      for (const k of ['width', 'height', 'rate']) if (v[k] !== undefined && (!Number.isInteger(v[k]) || v[k] < 2 || v[k] > 1920)) return { wrong: `${at}: ${k} ของไฟล์ที่สร้างต้องเป็นเลขเต็ม 2 ถึง 1920`, field: 'tests' };
    }
    out[id] = v as Given[string];
  }
  return out;
}

function testsOf(raw: unknown, inputs: Input[], outputs: Output[]): Test[] | Wrong {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return { wrong: 'การทดสอบ (tests) ต้องเป็นรายการ', field: 'tests' };
  if (raw.length > MOST_TESTS) return { wrong: `การทดสอบมีได้ไม่เกิน ${MOST_TESTS} ข้อ`, field: 'tests' };
  const out: Test[] = [];
  for (const [i, t] of raw.entries()) {
    const at = `การทดสอบข้อที่ ${i + 1}`;
    if (!isMap(t)) return { wrong: `${at} ต้องเป็นข้อมูลหนึ่งก้อน`, field: 'tests' };
    const id = String(t.id ?? `t${i + 1}`);
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(id) || out.some((x) => x.id === id)) return { wrong: `${at}: รหัส (id) ต้องเป็น a-z 0-9 และไม่ซ้ำ`, field: 'tests' };
    const by = t.by ?? 'builder';
    if (!['builder', 'evaluator', 'person'].includes(by)) return { wrong: `${at}: ผู้เขียน (by) ต้องเป็น builder, evaluator หรือ person`, field: 'tests' };
    const given = givenOf(t.given ?? {}, inputs, at);
    if ('wrong' in given) return given as Wrong;
    if (!Array.isArray(t.expect) || !t.expect.length) return { wrong: `${at}: ต้องบอกสิ่งที่คาดอย่างน้อยหนึ่งข้อ (expect)`, field: 'tests' };
    const expect: Expect[] = [];
    for (const e of t.expect) {
      if (!isMap(e) || !EXPECTS.includes(e.is)) return { wrong: `${at}: แต่ละข้อที่คาดต้องมี is เป็น ${EXPECTS.join(' · ')}`, field: 'tests' };
      const of = String(e.of ?? ''), output = outputs.find((o) => o.id === of);
      if (of !== 'error' && !output) return { wrong: `${at}: ไม่มีสิ่งที่ให้ออกมาชื่อ ${of.slice(0, 40)} (ใช้ error เมื่อคาดว่าต้องพัง)`, field: 'tests' };
      if ((of === 'error') !== (e.is === 'fails')) return { wrong: `${at}: "fails" ใช้กับ error เท่านั้น และ error ใช้ได้กับ "fails" เท่านั้น`, field: 'tests' };
      if (e.is === 'seconds' && (!output || !['video', 'sound'].includes(output.kind))) return { wrong: `${at}: "seconds" วัดได้เฉพาะไฟล์วิดีโอหรือเสียง`, field: 'tests' };
      if ((e.is === 'near' || e.is === 'seconds') && typeof e.value !== 'number') return { wrong: `${at}: "${e.is}" ต้องมีค่าเป็นตัวเลข`, field: 'tests' };
      if (e.within !== undefined && (typeof e.within !== 'number' || !(e.within >= 0))) return { wrong: `${at}: within ต้องเป็นตัวเลข 0 ขึ้นไป`, field: 'tests' };
      if (e.is === 'contains' && typeof e.value !== 'string') return { wrong: `${at}: "contains" ต้องมีคำที่หา`, field: 'tests' };
      expect.push({ of, is: e.is, ...(e.value === undefined ? {} : { value: e.value }), ...(e.within === undefined ? {} : { within: e.within }) });
    }
    if (expect.some((e) => e.of === 'error') && expect.length > 1) return { wrong: `${at}: ข้อที่คาดว่าต้องพังมีสิ่งที่คาดได้ข้อเดียว`, field: 'tests' };
    out.push({ id, name: words(t.name, 120) || id, by, given, expect });
  }
  return out;
}

/** a spec as it was sent, or what is wrong with it. code: 'must' a whole tool · 'may' a proposal (code may be missing) */
export function specOf(raw: unknown, code: 'must' | 'may' = 'must'): Read<ToolSpec | Proposal> {
  if (!isMap(raw)) return no('ต้องเป็นข้อมูลหนึ่งก้อน ( { … } )', 'form');
  if ((raw.form ?? FORM) !== FORM) return no(`แบบของเครื่องมือ (form) ต้องเป็น ${FORM}`, 'form');
  if (!ID.test(String(raw.id ?? ''))) return no('รหัส (id) ใช้ได้เฉพาะ a-z 0-9 และ - ยาวไม่เกิน 40', 'id');
  const version = raw.version ?? 1;
  if (!Number.isInteger(version) || version < 1 || version > 999_999) return no('รุ่น (version) ต้องเป็นเลขเต็ม 1 ขึ้นไป', 'version');
  const name = words(raw.name, 80), purpose = words(raw.purpose, 2000);
  if (!name) return no('ยังไม่มีชื่อ (name)', 'name');
  if (!purpose) return no('ยังไม่ได้บอกว่าเครื่องมือนี้ทำอะไร (purpose) คนที่กดอนุญาตอ่านบรรทัดนี้ก่อน', 'purpose');
  const inputs = partsOf(raw.inputs ?? [], 'inputs');
  if ('wrong' in inputs) return no(inputs.wrong, inputs.field);
  const outputs = partsOf(raw.outputs, 'outputs');
  if ('wrong' in outputs) return no(outputs.wrong, outputs.field);
  if ((raw.language ?? 'python') !== 'python') return no('ตอนนี้รับเฉพาะเครื่องมือที่เขียนด้วย Python (language)', 'language');
  const runtime = words(raw.runtime, 40);
  if (!VERSION.test(runtime)) return no('ต้องบอกรุ่นของ Python ที่ใช้ (runtime) เช่น 3.12.8', 'runtime');
  if (!Array.isArray(raw.programs ?? [])) return no('โปรแกรมที่ใช้ (programs) ต้องเป็นรายการ', 'programs');
  const programs: Program[] = [];
  for (const p of (raw.programs ?? []) as unknown[]) {
    if (!isMap(p) || !PROGRAMS.includes(p.name)) return no(`โปรแกรมที่ใช้ได้มีเฉพาะ ${PROGRAMS.join(' และ ')}`, 'programs');
    if (programs.some((x) => x.name === p.name)) return no(`โปรแกรม ${p.name} ถูกบอกสองครั้ง`, 'programs');
    const v = words(p.version, 40);
    if (!VERSION.test(v)) return no(`ต้องบอกรุ่นของ ${p.name} (version) เช่น 7.1`, 'programs');
    programs.push({ name: p.name, version: v });
  }
  if (!Array.isArray(raw.packages ?? [])) return no('แพ็กเกจ (packages) ต้องเป็นรายการ', 'packages');
  if ((raw.packages ?? []).length) return no(`รุ่นนี้ใช้ได้เฉพาะสิ่งที่มากับ Python เอง แอปไม่ติดตั้งแพ็กเกจให้ (${(raw.packages as unknown[]).map((p) => String(p).slice(0, 30)).join(', ')})`, 'packages');
  const limits = limitsOf(raw.limits);
  if ('wrong' in limits) return no(limits.wrong, limits.field);
  const text = typeof raw.code === 'string' ? raw.code : '';
  if (code === 'must' && !text.trim()) return no('ยังไม่มีโค้ด (code)', 'code');
  if (text.length > MOST_CODE) return no(`โค้ดยาวเกิน ${MOST_CODE.toLocaleString('en-US')} ตัวอักษร`, 'code');
  if (text.includes('\0')) return no('โค้ดมีอักขระว่าง (\\0) ซึ่งใช้ไม่ได้', 'code');
  if (text.trim() && !/^def run\(/m.test(text)) return no('โค้ดต้องมีฟังก์ชัน def run(inputs, files, out) ที่แอปเรียก', 'code');
  const tests = testsOf(raw.tests, inputs as Input[], outputs as Output[]);
  if ('wrong' in tests) return no(tests.wrong, tests.field);
  const spec = { form: FORM, id: raw.id as string, version, name, purpose, inputs: inputs as Input[], outputs: outputs as Output[], language: 'python' as const, runtime, programs, packages: [], limits, tests, ...(text.trim() || code === 'must' ? { code: text } : {}) };
  return { spec: spec as ToolSpec, wrong: null };
}
/** a whole tool or a refusal with the words (the caller makes a Refusal of it: this file knows no HTTP) */
export function mustSpec(raw: unknown): ToolSpec { const r = specOf(raw, 'must'); if (r.wrong !== null) throw new SpecWrong(r.wrong, r.field); return r.spec as ToolSpec; }
export class SpecWrong extends Error { field: string; constructor(message: string, field: string) { super(message); this.field = field; } }

// ---------- the print ----------

const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : isMap(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
/** sha256 over what the tool is and does: the spec, its code, runtime and programs; not its tests, who wrote it, or its version number. Every approval names one; another print is another version */
export function printOf(spec: Proposal): string {
  const { tests: _t, version: _v, code, ...rest } = spec;
  return crypto.createHash('sha256').update(JSON.stringify(sorted({ ...rest, code: code ?? '' }))).digest('hex');
}
/** sha256 of the tests of a print, so that a test plan is fixed before its first run */
export const testsPrint = (tests: Test[]): string => crypto.createHash('sha256').update(JSON.stringify(sorted(tests))).digest('hex');
export const short = (print: string): string => print.slice(0, 12);

// ---------- refusals, in words a person understands ----------

export const REFUSE = {
  off: 'เครื่องนี้ยังไม่เปิดให้ใช้เครื่องมือที่สร้างขึ้น (madeTools ใน config ของเครื่อง)',
  noBox: 'เครื่องนี้ไม่มีกล่องกันโปรแกรม (sandbox-exec) จึงไม่รันเครื่องมือที่สร้างขึ้นใดเลย',
  noRuntime: 'เครื่องนี้ยังไม่ได้บอกว่า Python รุ่นที่ใช้อยู่ที่ไหน หรือหาไม่พบ',
  probeOpen: (what: string) => `กล่องกันโปรแกรมยังปิดไม่สนิท (${what}) จึงไม่รันเครื่องมือที่สร้างขึ้นใดเลยจนกว่าจะแก้`,
  unknown: 'ไม่พบเครื่องมือนี้',
  notRegistered: (ref: string) => `เครื่องมือ ${ref} ยังไม่ได้ลงทะเบียน จึงใช้ในขั้นตอนไม่ได้`,
  switchedOff: (ref: string) => `เครื่องมือ ${ref} ถูกปิดใช้แล้ว ขั้นตอนนี้ต้องย้ายไปใช้รุ่นอื่น`,
  notTested: 'ยังลงทะเบียนไม่ได้: การทดสอบของรุ่นนี้ยังไม่ผ่านครบทุกข้อ',
  simulated: 'ยังลงทะเบียนไม่ได้: โค้ดหรือการทดสอบนี้มาจากตัวแทน (Simulated) ไม่ใช่ของจริง',
  otherPrint: 'สิ่งที่กดอนุญาตไม่ตรงกับรุ่นที่มีอยู่ตอนนี้ (print ไม่ตรง) เปิดหน้าใหม่แล้วดูอีกครั้ง',
  noEvaluator: 'ยังลงทะเบียนไม่ได้: ยังไม่มีการทดสอบจากผู้ตรวจอิสระ (evaluator)',
  client: 'ขั้นนี้ต้องให้ AI ของผู้ใช้เองทำผ่าน MCP งานที่ส่งจากหน้าเว็บจึงเริ่มไม่ได้',
} as const;
