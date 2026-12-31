// The case set of a project: one row in d.tests, whose versions hold the cases. A saved version never changes; a run keeps the number
// of the version it used. No DOM.
export const setOf = (d, p) => d.tests?.[p.tests] ?? d.tests?.[`t-${p.id}`] ?? null;
export const setLatest = (set) => set?.versions?.at(-1) ?? null;
export const setVersion = (d, p) => setLatest(setOf(d, p))?.v ?? null;
export function setCases(d, p, v = null) {
  const set = setOf(d, p);
  return (v == null ? setLatest(set) : set?.versions?.find((x) => x.v === v))?.cases ?? [];
}
export const setCase = (d, p, id, v = null) => setCases(d, p, v).find((c) => c.id === id) ?? null;

// what a person writes as one span per line: 0:21.0-0:24.2 pause, sofa shown
export const clockOf = (ms) => `${Math.floor(ms / 60_000)}:${(Math.floor((ms % 60_000) / 100) / 10).toFixed(1).padStart(4, '0')}`;
export const spanText = (s) => `${clockOf(s.from)}-${clockOf(s.to)} ${s.what ?? ''}`.trim();
export function parseSpans(text) {
  const spans = [], bad = [];
  for (const line of String(text ?? '').split('\n').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d+):(\d{1,2}(?:\.\d+)?)\s*[-–]\s*(\d+):(\d{1,2}(?:\.\d+)?)\s*(.*)$/.exec(line);
    const from = m ? Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000) : NaN, to = m ? Math.round((Number(m[3]) * 60 + Number(m[4])) * 1000) : NaN;
    if (!m || !(to > from)) bad.push(line); else spans.push({ from, to, what: m[5].trim() });
  }
  return { spans, bad };
}
