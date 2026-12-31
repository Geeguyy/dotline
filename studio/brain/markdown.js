// Markdown to plain rows, for notes and Skills. No HTML, no script, no remote picture: what looks like a tag stays words, a picture is
// named and not loaded, a link is kept only for http, https and mailto. Every row knows its line, so a passage can be shown where it
// stands. No DOM (view.js draws the rows).
//   blocks: { t: 'h', level, id, line, kids } · p · li { depth, mark, done, line, kids } · quote · code { lang, text } · table { head, rows } · hr · front { rows }
//   inline: { t: 'text'|'code'|'strong'|'em'|'link'|'note'|'pic', … }

export const slug = (s) => String(s).trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const SAFE = /^(https?:\/\/|mailto:)/i;
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\[\[([^[\]\n]+)\]\]|!\[([^\]\n]*)\]\(([^)\s]*)[^)\n]*\)|\[([^\]\n]+)\]\(([^)\s]+)[^)\n]*\)|\*\*(\S(?:[^\n]*?\S)?)\*\*|\*([^\s*](?:[^*\n]*?[^\s*])?)\*|(?<![\p{L}\p{N}_])_([^\s_](?:[^_\n]*?[^\s_])?)_(?![\p{L}\p{N}_])/gu;

export function inline(text) {
  const out = [];
  let at = 0;
  const words = (s) => { if (s) out.push({ t: 'text', text: s }); };
  for (const m of text.matchAll(INLINE)) {
    words(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out.push({ t: 'code', text: m[2] });
    else if (m[3] != null) out.push({ t: 'note', target: m[3].trim() });
    else if (m[5] != null) out.push({ t: 'pic', alt: m[4] || m[5] });
    else if (m[6] != null) out.push(SAFE.test(m[7]) ? { t: 'link', href: m[7], kids: inline(m[6]) } : { t: 'text', text: m[6] });
    else if (m[8] != null) out.push({ t: 'strong', kids: inline(m[8]) });
    else out.push({ t: 'em', kids: inline(m[9] ?? m[10]) });
  }
  words(text.slice(at));
  return out;
}
const cells = (s) => s.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

export function parse(text) {
  const L = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [], ids = new Map();
  let i = 0, para = null;
  const row = (b) => { para = null; out.push(b); };
  if (L[0] === '---') {
    const end = L.indexOf('---', 1);
    if (end > 0) {
      row({ t: 'front', line: 1, rows: L.slice(1, end).map((l) => /^([\w-]+):\s*(.*)$/.exec(l)).filter(Boolean).map((m) => ({ key: m[1], value: m[2] })) });
      i = end + 1;
    }
  }
  for (; i < L.length; i++) {
    const s = L[i], line = i + 1;
    let m;
    if ((m = /^\s*(```+|~~~+)\s*([\w-]*)/.exec(s))) {
      const from = i + 1;
      for (i = from; i < L.length && !L[i].trim().startsWith(m[1]);) i++;
      row({ t: 'code', line, lang: m[2], text: L.slice(from, i).join('\n') });
    } else if (!s.trim()) para = null;
    else if ((m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(s))) {
      const base = slug(m[2]) || 'section', n = (ids.get(base) ?? 0) + 1;
      ids.set(base, n);
      row({ t: 'h', level: m[1].length, id: n > 1 ? `${base}-${n}` : base, line, kids: inline(m[2]) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(s)) row({ t: 'hr', line });
    else if ((m = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(s))) {
      row({ t: 'li', line, depth: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), mark: /\d/.test(m[2]) ? m[2] : null, done: m[3] == null ? null : m[3] !== ' ', kids: inline(m[4]) });
      para = out.at(-1);
    } else if ((m = /^>\s?(.*)$/.exec(s))) row({ t: 'quote', line, kids: inline(m[1]) });
    else if (s.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(L[i + 1] ?? '') && L[i + 1].includes('-')) {
      const b = { t: 'table', line, head: cells(s), rows: [] };
      for (i += 1; L[i + 1]?.includes('|');) b.rows.push(cells(L[++i]));
      row(b);
    } else if (para) para.kids = [...para.kids, { t: 'text', text: '\n' }, ...inline(s.trim())];
    else { row({ t: 'p', line, kids: inline(s.trim()) }); para = out.at(-1); }
  }
  return out;
}

export const plain = (kids) => (kids ?? []).map((k) => (k.t === 'pic' ? k.alt : k.t === 'note' ? k.target : k.text ?? plain(k.kids))).join('');

// Runs over every [[…]] that is a link and not part of code, and puts back what fn gives.
export function mapLinks(text, fn) {
  let fence = null;
  return String(text ?? '').split('\n').map((s, i) => {
    const m = /^\s*(```+|~~~+)/.exec(s);
    if (fence) { if (s.trim().startsWith(fence)) fence = null; return s; }
    if (m) { fence = m[1]; return s; }
    return s.replace(/(`+)(?:[^`]|[^`].*?[^`])\1(?!`)|\[\[([^[\]\n]+)\]\]/g, (all, code, target) => (target == null ? all : fn(target.trim(), i + 1) ?? all));
  }).join('\n');
}

// The passages a search may quote: one per paragraph, list line, quote or table row, with the heading above it and its line.
export function passages(text) {
  const out = [];
  let head = null;
  for (const b of parse(text)) {
    if (b.t === 'h') { head = { id: b.id, title: plain(b.kids) }; continue; }
    const add = (s, line) => { if (s.trim()) out.push({ text: s.trim(), line, section: head?.id ?? null, sectionTitle: head?.title ?? null }); };
    if (b.t === 'table') b.rows.forEach((r, i) => add(r.map(plain).join(' · '), b.line + 2 + i));
    else if (b.kids) plain(b.kids).split('\n').forEach((s, i) => add(s, b.line + i));
  }
  return out;
}
// One section by its heading's id, down to the next heading of the same level or higher.
export function sectionText(text, id) {
  const heads = parse(text).filter((b) => b.t === 'h');
  const at = heads.findIndex((b) => b.id === id);
  if (at < 0) return null;
  const end = heads.slice(at + 1).find((b) => b.level <= heads[at].level);
  return String(text).replace(/\r\n?/g, '\n').split('\n').slice(heads[at].line - 1, end ? end.line - 1 : undefined).join('\n').trim();
}
