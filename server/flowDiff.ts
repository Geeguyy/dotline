// Two versions of a workflow made on the pages, side by side: what changed in words (for whoever reads before a yes), and what of it takes a check or a stop away (releaseRisk.ts).
import type { Change } from './versionDiff.ts';
import type { MadeStep, OnFail, To } from './steps/made.ts';
import type { Rule } from './steps/rules.ts';
import type { ThaiBeside } from './architect/english.ts';
import { HIDES, isHide } from './steps/hide.ts';
import { builtIn, type Find, type Settings } from './steps/builtIn.ts';
import { readTable } from './csv.ts';
import { TEMPLATES } from './steps/drawn.ts';
import type { ToolStep } from './steps/tool.ts';
import { pinOf } from './appAgents/door.ts';
import { agentsHere } from './appAgents/shelf.ts';
import { stepOn, type FormField, type Version } from './versions.ts';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const skillsOf = (s: MadeStep) => (s.skills ?? []).map((k) => [k.name, k.text]); // the Thai beside a skill is nothing an AI reads
const KIND: Record<string, string> = { ai: 'AI ทำ', check: 'โค้ดตรวจ', sort: 'แยกเรื่อง', ask: 'ถามกลับ', person: 'คนทำ', gate: 'คนอ่านและตัดสิน', tool: 'ใช้ tool', drawn: 'หน้าเว็บวาด', 'local-script': 'เครื่องนี้ทำ' };
export const toWords = (to: To | undefined): string => (!to || to.who === 'sender' ? 'คนส่งงาน' : to.who === 'person' ? `บัญชี ${to.user}` : `แผนก ${to.id}`);
/** nameOf: the name of a step, where one says to go on elsewhere */
export const failWords = (f: OnFail | undefined, nameOf: (id: string) => string = (id) => id): string => (!f || f.do === 'stop' ? 'หยุดและบอกเหตุผล' : f.do === 'step' ? `ไปต่อที่ขั้น "${nameOf(f.step)}"` : f.do === 'answer' ? `ใช้คำตอบ "${f.text}"` : `ส่งให้${toWords(f.to)}`);
/** fields: the form of the version, so that a rule that reads a field of it says its name */
export function ruleWords(r: Rule, fields: Pick<FormField, 'id' | 'name'>[] = []): string {
  switch (r.rule) {
    case 'banned': return `ห้ามมีคำว่า ${r.words.join(', ')}`;
    case 'contains': return `ต้องมีคำว่า ${r.words.map((w) => { if (!w.startsWith('field:')) return w; const f = fields.find((x) => `field:${x.id}` === w); return f ? `ช่อง "${f.name}"` : 'ช่องของฟอร์ม'; }).join(', ')}`;
    case 'length': return `ยาวไม่เกิน ${r.max} ตัวอักษร${r.min ? ` และไม่สั้นกว่า ${r.min}` : ''}`;
    case 'fields-present': return `ต้องกรอก ${r.fields.join(', ')}`;
    case 'names-a-note': return 'ต้องบอกว่ามาจากโน้ตไหน';
    case 'only-listed': return `${r.what === 'number' ? 'ตัวเลข' : 'ราคา'}ต้องมีในโน้ต "${r.note}"`;
    case 'same-numbers': return 'เลขยาวต้องตรงกับที่ส่งมา';
    case 'ai-reads': return `ให้ AI อ่าน: ${r.text}`;
  }
}
// ---------- a tool, a system of the company, a script of this machine, a picture the page draws ----------
type Works = Partial<ToolStep> & { script?: string; template?: string; tone?: string; look?: string };
const worksOf = (s: MadeStep): Works => s as unknown as Works;
/** a system stands as "system:<code>" here; whoever shows it puts the name in its place (connectors/names.ts) */
const toolWords = (s: MadeStep): string => { const { tool } = worksOf(s); return !tool ? '(ไม่มี)' : builtIn(tool)?.name ?? tool; };
const TAKES: Record<Find['take'], string> = { words: 'คำจากรายการ', model: 'รหัสรุ่น', number: 'เลขยาว', price: 'ราคา', date: 'วันที่' }, HOW: Record<string, string> = { '<=': 'ไม่เกิน', '<': 'น้อยกว่า', '>=': 'ไม่น้อยกว่า', '>': 'มากกว่า', '=': 'เท่ากับ' };
const findWords = (f: Find): string => `${f.name} (${TAKES[f.take] ?? f.take}${f.words?.length ? `: ${f.words.map((w) => `${w.value}${w.any?.length ? ` หรือ ${w.any.join(' หรือ ')}` : ''}`).join(', ')}` : ''}${f.must ? ', ไม่พบแล้วไม่ผ่าน' : ''})`;
/** what two settings differ in: of a list of things to find only those that are new, gone or other, so that whoever reads need not hold two long lists against each other */
function setsWords(old: MadeStep, s: MadeStep): Told {
  const was = worksOf(old).set, now = worksOf(s).set; if (was?.table !== undefined && now?.table !== undefined) return tablesWords(was, now);
  const a = was?.finds, b = now?.finds; if (!a || !b) return { before: setWords(old), after: setWords(s) };
  const only = (x: Find[], y: Find[]) => x.filter((f) => !y.some((g) => same(f, g))).map(findWords).join(' · '), kept = b.filter((f) => a.some((g) => same(f, g))).length, rest = kept ? `ที่เหลือ ${kept} อย่างเหมือนเดิม` : '';
  return { before: only(a, b) || 'ไม่มีข้อนี้', after: [only(b, a) || (a.length > b.length ? '(เอาออก)' : '(เรียงใหม่)'), rest].filter(Boolean).join(' · ') };
}
const FIRST_ROWS = 8;
export type Told = { before: string; after: string; rest?: [string, string][] };
/** a table: how many rows came, went and changed, and each of them with what it was and is, by the column it is found with. A price that went from 66 to 660 is what whoever approves has to see */
export function tablesWords(was: Pick<Settings, 'table' | 'key'>, now: Pick<Settings, 'table' | 'key'>): Told {
  const read = (x: Pick<Settings, 'table' | 'key'>) => { try { const [heads = [], ...rows] = readTable(x.table ?? ''), key = Math.max(0, heads.indexOf(x.key ?? heads[0])), seen = new Map<string, number>(); return { heads, key, rows: new Map(rows.map((r) => { const id = r[key] ?? '', n = (seen.get(id) ?? 0) + 1; seen.set(id, n); return [n > 1 ? `${id} (แถวที่ ${n})` : id, r] as const; })) }; } catch { return null; } };
  const a = read(was), b = read(now); if (!a || !b) return { before: a ? `${a.rows.size} แถว` : '(อ่านตารางไม่ออก)', after: b ? `${b.rows.size} แถว` : '(อ่านตารางไม่ออก)' };
  const cell = (t: { heads: string[]; key: number }, r: string[], only: string[] | null = null) => t.heads.map((h, i) => (i === t.key || (only && !only.includes(h)) ? null : `${h} ${r[i] || '(ว่าง)'}`)).filter(Boolean).join(', ') || '(ไม่มีคอลัมน์นี้)', lines: [string, string][] = [];
  let changed = 0, gone = 0, came = 0;
  for (const [id, r] of a.rows) { const n = b.rows.get(id); if (!n) { gone += 1; lines.push([`${id}: ${cell(a, r)}`, `${id}: (เอาออก)`]); continue; } const other = [...new Set([...a.heads, ...b.heads])].filter((h) => (r[a.heads.indexOf(h)] ?? '') !== (n[b.heads.indexOf(h)] ?? '')); if (other.length) { changed += 1; lines.push([`${id}: ${cell(a, r, other)}`, `${id}: ${cell(b, n, other)}`]); } }
  for (const [id, r] of b.rows) if (!a.rows.has(id)) { came += 1; lines.push([`${id}: (ไม่มี)`, `${id}: ${cell(b, r)}`]); }
  const key = a.heads[a.key] === b.heads[b.key] ? null : [`ค้นจาก ${a.heads[a.key]}`, `ค้นจาก ${b.heads[b.key]}`], first = lines.slice(0, FIRST_ROWS), rest = lines.slice(FIRST_ROWS);
  const how = [changed ? `เปลี่ยน ${changed}` : '', came ? `เพิ่ม ${came}` : '', gone ? `เอาออก ${gone}` : '', b.rows.size - changed - came ? `เหมือนเดิม ${b.rows.size - changed - came}` : ''].filter(Boolean).join(' · ');
  return { before: [`${a.rows.size} แถว`, key?.[0], ...first.map((l) => l[0])].filter(Boolean).join('\n'), after: [`${b.rows.size} แถว: ${how}${lines.length || key ? '' : ' แต่เรียงใหม่'}`, key?.[1], ...first.map((l) => l[1])].filter(Boolean).join('\n'), ...(rest.length ? { rest } : {}) };
}
function setWords(s: MadeStep): string {
  const { set } = worksOf(s); if (!set || !Object.keys(set).length) return '(ไม่มี)';
  if (set.finds) return set.finds.map(findWords).join(' · ');
  if (set.table !== undefined) return `ตาราง ${set.table.split('\n').filter((l) => l.trim()).length - 1} แถว${set.key ? ` ค้นจาก ${set.key}` : ''}`;
  return set.how ? `ต้อง${HOW[set.how] ?? set.how}` : JSON.stringify(set);
}
const fromWords = (source: string): string => { const at = source.indexOf(':'), kind = at < 0 ? source : source.slice(0, at), rest = source.slice(at + 1); return kind === 'field' ? `ช่อง ${rest}` : kind === 'fact' ? `${rest} ที่ขั้นก่อนหาได้` : kind === 'text' ? `คำที่ตั้งไว้ "${rest}"` : kind === 'answer' ? 'คำตอบตอนนี้' : 'ทุกช่องที่ส่งมา'; };
const inWords = (s: MadeStep): string => { const w = worksOf(s), all = Object.entries(w.with ?? {}).map(([k, v]) => `${k} จาก ${fromWords(v)}`); return [...all, ...(w.put === 'answer' ? ['ผลเป็นคำตอบเลย'] : [])].join(' · ') || '(ไม่มี)'; };
const drawWords = (s: MadeStep): string => { const w = worksOf(s); return w.template ? `${TEMPLATES[w.template]?.name ?? w.template}${w.tone ? ` สี${w.tone}` : ''}` : '(ไม่มี)'; };
/** a step of code that stops what is not right, though it is no check by its kind */
const guards = (s: MadeStep): string[] => { const { tool, set } = worksOf(s); return tool === 'compare-numbers' ? [`เทียบตัวเลข ${set?.how ? `ต้อง${HOW[set.how] ?? set.how}` : ''}`.trim()] : tool === 'extract' ? (set?.finds ?? []).filter((f) => f.must).map((f) => `ต้องพบ${f.name}`) : []; };
export const isGuard = (s: MadeStep): boolean => guards(s).length > 0;
/** what looks at the answers of a drawn app: [the step, who looks, what it asks]; for whoever reads its score */
export const checkedBy = (v: Version): [string, string, string][] => stepsOf(v).flatMap((s) => [...(s.rules ?? []).map((r): [string, string, string] => [s.name, r.rule === 'ai-reads' ? 'AI' : 'โค้ด', ruleWords(r, v.form?.fields)]), ...guards(s).map((g): [string, string, string] => [s.name, 'โค้ด', g])]);

/** a question back: what is asked, when, and what has to be missing. Only the question would hide that it is asked less often */
export const askWords = (r: { ask: string; when: string[]; has: string[] | 'number' | 'model' }): string => `${r.ask} (${r.when.length ? `เมื่อพูดถึง ${r.when.join(', ')}` : 'ดูทุกครั้ง'} แล้วยังไม่มี${r.has === 'model' ? 'รหัสรุ่น' : r.has === 'number' ? 'เลข' : `คำว่า ${r.has.join(', ')}`})`;
const FIELD: Record<string, string> = { text: 'ข้อความสั้น', long: 'ข้อความยาว', number: 'ตัวเลข', choice: 'เลือกหนึ่ง', file: 'ไฟล์' };
const fieldWords = (f: FormField): string => `${f.name} (${[FIELD[f.kind] ?? f.kind, f.accept, f.must ? '' : 'เว้นได้', f.min !== undefined ? `อย่างน้อย ${f.min}` : '', f.max !== undefined ? `ไม่เกิน ${f.max}` : '', f.options?.length ? `ตัวเลือก ${f.options.map(([code, words]) => (code === words ? words : `${words} [${code}]`)).join(' / ')}` : '', f.default ? `ค่าเริ่ม ${f.default}` : '', f.help ? `คำอธิบาย "${f.help}"` : ''].filter(Boolean).join(', ')})`;
/** two forms: only the fields that came, went or are other */
function formsWords(was: FormField[], now: FormField[]): Told {
  if (!was.length || !now.length) return { before: was.map(fieldWords).join('\n') || '(ไม่มี)', after: now.map(fieldWords).join('\n') || '(ไม่มี)' };
  const ids = [...new Set([...was, ...now].map((f) => f.id))], pairs = ids.map((id) => [was.find((f) => f.id === id), now.find((f) => f.id === id)] as const).filter(([a, b]) => !same(a, b)), kept = ids.length - pairs.length;
  return { before: pairs.map(([a]) => (a ? fieldWords(a) : '(ไม่มีช่องนี้)')).join('\n') || '(ลำดับเดิม)', after: [...pairs.map(([, b]) => (b ? fieldWords(b) : '(เอาออก)')), pairs.length ? '' : `(เรียงใหม่: ${now.map((f) => f.name).join(', ')})`, pairs.length && kept ? `ที่เหลือ ${kept} ช่องเหมือนเดิม` : ''].filter(Boolean).join('\n') };
}
/** what a step holds and has no line of its own above: named too, so that nothing in it changes without a word */
const SAID_ABOVE = new Set(['id', 'name', 'kind', 'orders', 'skills', 'thai', 'rules', 'sorts', 'asks', 'onFail', 'sign', 'to', 'hide', 'limits', 'model', 'effort', 'notes', 'tool', 'with', 'put', 'set', 'script', 'template', 'tone', 'look']), OTHER: Record<string, string> = { onlyWhen: 'ทำเฉพาะเมื่อติดป้าย', by: 'ใครตัดสิน', list: 'ให้คนตอบทีละแถว', does: 'สิ่งที่คนต้องดู', what: 'คำอธิบาย' };
const plainOf = (x: unknown): string => (x === undefined || x === null || x === '' || x === false ? '(ไม่มี)' : x === true ? 'ใช่' : typeof x === 'string' ? ({ ai: 'AI', code: 'โค้ด' } as Record<string, string>)[x] ?? x : JSON.stringify(x));

const hides = (s: MadeStep): string => (s.hide ?? []).map((x) => (isHide(x) ? HIDES[x] : x)).join(', ') || '(ไม่ปิดอะไร)';
/** what somebody who reads only Thai is told beside English orders */
const thaiWords = (s: MadeStep): string => { const t = (s as { thai?: ThaiBeside }).thai; return t ? `สรุปภาษาไทยของคำสั่งนี้${t.old ? ' (สรุปไว้ก่อนแก้คำสั่งครั้งหลัง)' : ''}: ${t.says}` : ''; };
/** the orders in English of a version that are new or other than in the one in use, each with the Thai its maker wrote and what got lost between the two: for a second person who reads only Thai */
export function inEnglish(from: Version | null, to: Version): { step: string; skill: string | null; orders: string; says: string; was: string; old: boolean; lost: string[]; fine: string[] }[] {
  return stepsOf(to).flatMap((s) => {
    const old = stepsOf(from).find((x) => x.id === s.id), one = (skill: string | null, orders: string, t: ThaiBeside | undefined, had: string | undefined) => (t && orders !== had ? [{ step: s.name, skill, orders, says: t.says, was: t.was, old: t.old === true, lost: t.lost ?? [], fine: t.fine ?? [] }] : []);
    return [...one(null, s.orders ?? '', (s as { thai?: ThaiBeside }).thai, old?.orders), ...((s.skills ?? []) as { name: string; text: string; thai?: ThaiBeside }[]).flatMap((k) => one(k.name, k.text, k.thai, old?.skills?.find((x) => x.name === k.name)?.text))];
  });
}
const stepsOf = (v: Version | null): MadeStep[] => (v?.flow?.steps ?? []) as MadeStep[];

/** the app's own agents a version asks in its steps, by id: those that work in jobs (appAgents/) */
export function agentsAsked(v: Version, flow: { steps: { kind: string; mapStep?: string }[] } | undefined = v.flow): string[] {
  if (v.form) return stepsOf(v).some((s) => s.kind === 'check' && (s.rules ?? []).some((r) => r.rule === 'ai-reads')) ? ['judge'] : [];
  const steps = flow?.steps ?? [], sorts = steps.find((s) => s.kind === 'risk-sort');
  return [...(v.config.aiCheck && steps.some((s) => s.kind === 'llm-judge') ? ['judge'] : []), ...(sorts && (!sorts.mapStep || stepOn(v.config, sorts.mapStep)) ? ['risk'] : [])];
}
/** another version of one of the app's own agents: whoever approves reads which, and from what to what. */
export const agentChanges = (from: Version | null, to: Version): Change[] => agentsHere().filter((a) => a.kind === 'job' && from && pinOf(from.config, a.id) !== pinOf(to.config, a.id))
  .map((a) => ({ group: 'ai' as const, label: `Agent ของแอป "${a.name}"`, before: `รุ่น ${pinOf(from!.config, a.id)}`, after: `รุ่น ${pinOf(to.config, a.id)}` }));

/** null when neither was made on the pages */
export function flowChanges(from: Version | null, to: Version): Change[] | null {
  if (!to.form) return null;
  const was = stepsOf(from), now = stepsOf(to), out: Change[] = [], add = (group: Change['group'], label: string, before: string, after: string) => void out.push({ group, label, before, after });
  for (const s of was.filter((x) => !now.some((y) => y.id === x.id))) add('steps', `ขั้น "${s.name}"`, KIND[s.kind] ?? s.kind, '(เอาออก)');
  for (const s of now) {
    const old = was.find((x) => x.id === s.id), at = `ขั้น "${s.name}"`;
    if (!old) { add('steps', at, '(ไม่มี)', `${KIND[s.kind] ?? s.kind}${s.rules?.length ? `: ${s.rules.map((r) => ruleWords(r, to.form?.fields)).join(' · ')}` : s.orders ? `: ${[s.orders, thaiWords(s)].filter(Boolean).join('\n')}` : s.kind === 'tool' ? `: ${toolWords(s)}` : s.kind === 'local-script' ? `: ${worksOf(s).script}` : s.kind === 'drawn' ? `: ${drawWords(s)}` : ''}`); continue; }
    if (old.name !== s.name) add('steps', 'ชื่อขั้น', old.name, s.name);
    if (!same(old.kind, s.kind)) add('steps', at, KIND[old.kind] ?? old.kind, KIND[s.kind] ?? s.kind);
    if (!same(old.orders, s.orders) || !same(skillsOf(old), skillsOf(s))) { const words = (x: MadeStep) => [x.orders, ...(x.skills ?? []).map((k) => `${k.name}: ${k.text}`), thaiWords(x)].filter(Boolean).join('\n') || '(ไม่มี)'; add('rules', `คำสั่งของ${at}`, words(old), words(s)); }
    if (!same(old.rules, s.rules)) add('rules', `ข้อตรวจของ${at}`, (old.rules ?? []).map((r) => ruleWords(r, from?.form?.fields)).join(' · ') || '(ไม่มี)', (s.rules ?? []).map((r) => ruleWords(r, to.form?.fields)).join(' · ') || '(ไม่มี)');
    if (!same(old.sorts, s.sorts)) { const words = (x: MadeStep) => (x.sorts ?? []).map((r) => `${r.mark}: ${[r.words.join(', '), r.means].filter(Boolean).join(' · ')}`).join('\n') || '(ไม่มี)'; add('rules', `ป้ายของ${at}`, words(old), words(s)); }
    if (!same(old.asks, s.asks)) { const words = (x: MadeStep) => (x.asks ?? []).map(askWords).join('\n') || '(ไม่มี)'; add('rules', `คำถามกลับของ${at}`, words(old), words(s)); }
    { const a = failWords(old.onFail, (id) => was.find((x) => x.id === id)?.name ?? id), b = failWords(s.onFail, (id) => now.find((x) => x.id === id)?.name ?? id); if (a !== b || !same(old.onFail, s.onFail)) add('rules', `เมื่อ${at}ทำไม่ได้`, a, b); }
    { const [a, b] = [worksOf(old), worksOf(s)];
      if (!same(a.tool, b.tool) && b.tool) add('steps', `Tool ของ${at}`, toolWords(old), toolWords(s));
      if (!same(a.set, b.set)) out.push({ group: 'rules', label: `สิ่งที่ tool ใช้ใน${at}`, ...setsWords(old, s) });
      if (s.kind === 'drawn' ? drawWords(old) !== drawWords(s) : false) add('steps', `แม่แบบของ${at}`, drawWords(old), drawWords(s));
      if (!same([a.with, a.put], [b.with, b.put]) && (a.tool || a.template)) add('steps', `ข้อมูลเข้าของ${at}`, inWords(old), inWords(s));
      if (!same(a.script, b.script)) add('steps', `สคริปต์ของ${at}`, a.script ?? '(ไม่มี)', b.script ?? '(ไม่มี)');
      if (!same(a.look, b.look)) add('rules', `สิ่งที่คนต้องติ๊กใน${at}`, a.look ?? '(ไม่มี)', b.look ?? '(ไม่มี)'); }
    if (!same(old.sign, s.sign)) add('steps', `ป้ายของไฟล์หลัง${at}`, old.sign ? `${old.sign}โดย (ชื่อคนที่ผ่าน)` : '(ไม่มี)', s.sign ? `${s.sign}โดย (ชื่อคนที่ผ่าน)` : '(ไม่มี)');
    if (!same(old.to, s.to)) add('steps', `${at} ส่งให้`, toWords(old.to), toWords(s.to));
    if (hides(old) !== hides(s)) add('rules', `ปิดก่อน AI อ่าน ใน${at}`, hides(old), hides(s));
    if (!same(old.limits, s.limits)) { const words = (x: MadeStep) => Object.entries(x.limits ?? {}).map(([k, v]) => `${{ seconds: 'วินาที', tries: 'ครั้ง', chars: 'ตัวอักษร' }[k]} ${v}`).join(' · ') || 'ค่าของแอป'; add('limits', `เพดานของ${at}`, words(old), words(s)); }
    if (!same([old.model, old.effort], [s.model, s.effort])) add('ai', `AI ของ${at}`, old.model ? `${old.model} · effort ${old.effort}` : 'ค่าของแอป', s.model ? `${s.model} · effort ${s.effort}` : 'ค่าของแอป');
    { const [a, b] = [old, s] as unknown as Record<string, unknown>[]; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!SAID_ABOVE.has(k) && !same(a[k], b[k])) add('steps', `${OTHER[k] ?? k} ใน${at}`, plainOf(a[k]), plainOf(b[k])); }
    if (!same(old.notes, s.notes)) add('notes', `โน้ตที่${at}อ่าน`, (old.notes ?? []).join(', ') || '(ไม่อ่าน)', (s.notes ?? []).join(', ') || '(ไม่อ่าน)');
  }
  out.push(...agentChanges(from, to));
  if (!same(from?.form?.fields, to.form.fields)) out.push({ group: 'steps', label: 'ฟอร์มที่พนักงานกรอก', ...formsWords(from?.form?.fields ?? [], to.form.fields) });
  return out;
}

/** what makes a second person look: something that checks, stops or hides is gone or looser */
export function flowRisks(from: Version | null, to: Version): string[] | null {
  if (!to.form) return null;
  const now = stepsOf(to), out: string[] = [];
  if (!now.some((s) => s.kind === 'gate' || s.kind === 'person')) out.push('workflow ไม่มีขั้นที่คนตัดสินก่อนใช้คำตอบ');
  for (const old of stepsOf(from)) {
    const s = now.find((x) => x.id === old.id), at = `ขั้น "${old.name}"`;
    // a script may be the one that checks a set, and code cannot tell: one that is gone is looked at
    if ((['check', 'gate', 'person', 'sort', 'ask', 'local-script'].includes(old.kind) || isGuard(old)) && s?.kind !== old.kind) { out.push(`เอา${at}ออก`); continue; }
    if (!s) continue;
    const lost = (old.rules ?? []).filter((r) => !(s.rules ?? []).some((x) => (r.rule === 'banned' && x.rule === 'banned' ? r.words.every((w) => x.words.includes(w)) : r.rule === 'length' && x.rule === 'length' ? x.max <= r.max && (x.min ?? 0) >= (r.min ?? 0) : same(r, x))));
    if (lost.length) out.push(`${at} ตรวจน้อยลง: ${lost.map((r) => ruleWords(r, from?.form?.fields)).join(' · ')}`);
    const open = guards(old).filter((g) => !guards(s).includes(g));
    if (open.length) out.push(`${at} ตรวจน้อยลง: ${open.join(' · ')}`);
    if (worksOf(old).look && !worksOf(s).look) out.push(`${at} ไม่ให้คนติ๊กแล้วว่า "${worksOf(old).look}"`);
    if ((old.kind === 'check' || isGuard(old)) && ['stop', 'person'].includes(old.onFail?.do ?? 'stop') && s.onFail?.do === 'step') out.push(`${at} เคยหยุดหรือให้คนดูเมื่อไม่ผ่าน ตอนนี้ไปต่อที่ขั้นอื่น`);
    if ((old.kind === 'check' || isGuard(old)) && (old.onFail?.do ?? 'stop') !== 'answer' && s.onFail?.do === 'answer') out.push(`${at} เคยหยุดหรือให้คนดูเมื่อไม่ผ่าน ตอนนี้ใช้คำตอบที่ตั้งไว้`);
    if (!same(old.to, s.to)) out.push(`${at} ส่งให้คนอื่นแทน`);
    if (old.onlyWhen !== s.onlyWhen && s.onlyWhen) out.push(`${at} ทำเฉพาะเมื่อติดป้าย "${s.onlyWhen}"`);
    const words = (old.sorts ?? []).flatMap((r) => r.words.filter((w) => !(s.sorts ?? []).some((x) => x.mark === r.mark && x.words.includes(w))));
    if (words.length) out.push(`คำที่ไม่ติดป้ายแล้ว: ${words.join(', ')}`);
    const shown = (old.hide ?? []).filter((x) => !(s.hide ?? []).includes(x));
    if (shown.length) out.push(`${at} ไม่ปิด${shown.map((x) => (isHide(x) ? HIDES[x] : x)).join(', ')}ก่อน AI อ่านแล้ว`);
  }
  for (const c of agentChanges(from, to)) out.push(`เปลี่ยน ${c.label} จาก${c.before} เป็น${c.after} โค้ดบอกไม่ได้ว่าเข้มขึ้นหรือหลวมลง`);
  if (from) for (const name of Object.keys(from.notes).filter((n) => !to.notes[n])) out.push(`เลิกให้ AI อ่านโน้ต: ${name}`);
  return out;
}
