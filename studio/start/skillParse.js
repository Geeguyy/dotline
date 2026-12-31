// Reads a SKILL.md in the browser: name and description from the front matter, its sections, the lines that constrain,
// and the files it mentions. Nothing in it is run; code it mentions is only listed.

const CONSTRAINT = /\b(must|never|always|do not|don't|(?<!reference )only|required)\b/i;
const FILE = /`([^`\s]+\.[a-z0-9]{1,5})`|\]\(([^)\s]+\.[a-z0-9]{1,5})\)|(?:^|\s)((?:[\w-]+\/)+[\w.-]+\.[a-z0-9]{1,5})(?=[\s.,;:)]|$)/gim;
const CODE = /\.(py|js|ts|sh|rb|go|ps1|bat|exe)$/i;

export function parseSkill(text) {
  const out = { name: null, description: null, sections: [], constraints: [], files: [] };
  let body = text.replace(/\r\n/g, '\n');
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (fm) {
    for (const line of fm[1].split('\n')) {
      const m = /^(\w[\w-]*):\s*(.*)$/.exec(line);
      if (m && m[1] === 'name') out.name = m[2].trim().replace(/^["']|["']$/g, '');
      if (m && m[1] === 'description') out.description = m[2].trim().replace(/^["']|["']$/g, '');
    }
    body = body.slice(fm[0].length);
  }
  const lines = body.split('\n');
  let current = null;
  let inCode = false;
  for (const raw of lines) {
    if (/^```/.test(raw.trim())) { inCode = !inCode; if (current) current.lines++; continue; }
    const hm = !inCode && /^(#{1,4})\s+(.+)$/.exec(raw);
    if (hm) {
      if (hm[1].length === 1 && !out.name) out.name = hm[2].trim();
      current = { title: hm[2].trim(), level: hm[1].length, lines: 0 };
      out.sections.push(current);
      continue;
    }
    if (current && raw.trim()) current.lines++;
    const line = raw.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim();
    if (!inCode && line && CONSTRAINT.test(line) && !/^#/.test(raw)) out.constraints.push({ text: line, section: current?.title ?? '' });
    for (const m of raw.matchAll(FILE)) {
      const f = (m[1] ?? m[2] ?? m[3]).replace(/^\.\//, '');
      if (out.files.some((x) => x.name === f) || /^https?:/.test(f)) continue;
      // a file named under Output is what the workflow makes, not something to attach
      out.files.push({ name: f, code: CODE.test(f), output: /output|result/i.test(current?.title ?? '') });
    }
  }
  if (!out.description) {
    const first = lines.find((l) => l.trim() && !/^#/.test(l));
    out.description = first?.trim() ?? '';
  }
  return out;
}
