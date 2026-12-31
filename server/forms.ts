// What an employee filled in, checked against the form of the version that will read it. The page checks the same things while one types; this is what counts.
import { maskPersonalInfo } from './pii.ts';
import { Refusal } from './util.ts';
import type { Form, FormField } from './versions.ts';

export const MOST_LONG = 20_000, MOST_SHORT = 500;
const letters = (s: string): number => [...s].length;

function problemOf(f: FormField, value: string): string | null {
  if (!value) return f.must ? 'ยังว่างอยู่' : null;
  const most = Math.min(f.max && ['text', 'long'].includes(f.kind) ? f.max : f.kind === 'long' ? MOST_LONG : MOST_SHORT, MOST_LONG);
  if (['text', 'long'].includes(f.kind)) return letters(value) > most ? `ยาว ${letters(value).toLocaleString('en')} ตัวอักษร ใส่ได้ไม่เกิน ${most.toLocaleString('en')}` : null;
  if (f.kind === 'choice') return f.options?.some(([v]) => v === value) ? null : 'ไม่มีตัวเลือกนี้';
  const n = Number(value);
  return !Number.isFinite(n) ? 'ต้องเป็นตัวเลข' : f.min !== undefined && n < f.min ? `น้อยสุดคือ ${f.min}` : f.max !== undefined && n > f.max ? `มากสุดคือ ${f.max}` : null;
}

/** what was filled in as people read it: a choice is kept by its code, and is given on by its words. Every step reads these (workflow.ts), so an AI and a check never meet a code */
export const inWords = (form: Form | undefined, input: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(input).map(([id, v]) => { const f = form?.fields.find((x) => x.id === id); return [id, f?.kind === 'choice' ? f.options?.find(([o]) => o === v)?.[1] ?? v : v]; }));
export type Filled = { input: Record<string, string>; message: string; masked: number; files: Record<string, string> };
/** phones and addresses are taken out before anything is kept, as for every message. message: the same as one text, for lists and searches: one field stands without its name */
/** nameOf: the name of a file that was sent (uploads.ts), by the field and its id, or null when there is none. Without it (a try, a test) a file is only its name. files: the ids, by field */
export function fill(form: Form, asked: unknown, nameOf: ((field: string, id: string) => string | null) | null = null): Filled {
  const given = (asked && typeof asked === 'object' && !Array.isArray(asked) ? asked : {}) as Record<string, unknown>, problems: { field: string; name: string; why: string }[] = [], input: Record<string, string> = {}, files: Record<string, string> = {};
  let masked = 0;
  for (const f of form.fields) {
    if (f.drawn && !given[f.id]) continue; // the page draws it when a job is sent; a try, a test and a row of a batch have none (jobs.ts asks for it)
    const raw = given[f.id], value = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '', name = f.kind === 'file' && value && nameOf ? nameOf(f.id, value) : null, why = f.kind === 'file' && value ? (nameOf && !name ? 'เลือกไฟล์อีกครั้ง' : null) : problemOf(f, value);
    if (why) problems.push({ field: f.id, name: f.name, why });
    else if (value && f.kind === 'file') { input[f.id] = name ?? value.slice(0, 100); if (name) files[f.id] = value; }
    else if (value) { const clean = ['text', 'long'].includes(f.kind) ? maskPersonalInfo(value) : { text: value, count: 0 }; input[f.id] = clean.text; masked += clean.count; }
  }
  if (problems.length) throw new Refusal(problems.map((p) => `${p.name}: ${p.why}`).join(' · '), 400, { problems });
  const kept = form.fields.filter((f) => input[f.id]), said = inWords(form, input);
  return { input, masked, files, message: kept.length === 1 ? said[kept[0].id] : kept.map((f) => `${f.name}: ${said[f.id]}`).join('\n') };
}
