// Supporting files as items of the catalogue (kind "file", written file:sofa-lamai-ep12-srt@1): name, type, size, version and where it
// came from. The bytes stay where they are; a text is read from where it is kept, never copied. Nothing here opens or runs a file.
import { latestOf, versionsOf } from '../resources.js';
import { freeId } from '../brain/links.js';
import { versionAt } from '../brain/versions.js';
import { inScope } from '../brain/scope.js';

const TYPES = { srt: 'transcript', vtt: 'transcript', csv: 'table', tsv: 'table', md: 'text', txt: 'text', json: 'data', pdf: 'document', docx: 'document', mp4: 'video', mov: 'video', mp3: 'audio', wav: 'audio', png: 'picture', jpg: 'picture', jpeg: 'picture', py: 'code', js: 'code', ts: 'code', sh: 'code' };
export const extOf = (name) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
export const typeOf = (name) => TYPES[extOf(name)] ?? 'other';
export const baseName = (name) => String(name).split(/[\\/]/).at(-1);
export const TEXT = ['transcript', 'table', 'text', 'data', 'code'];

export function newFile({ name, size = null, project, by, taken, content = null, kept = false, source = null }, at) {
  const base = baseName(name);
  return { id: freeId(taken, base), kind: 'file', type: typeOf(base), name: base, scope: { level: 'project', id: project }, owner: by, status: 'approved', source: source ?? { kind: 'person', by, at }, tags: [],
    versions: [version('1', { base, size, by, at, content, kept, change: 'Attached' })] };
}
// kept: the text stands in d.fileText under the file's name; content: a text that came in with this version
const version = (v, { base, size, by, at, content, kept, change }) => ({ v, at, by, change, name: base, size, approval: { by, at }, ...(content != null ? { content } : kept ? { kept: base } : {}) });
// attaching a file is the person's yes to it; a new file under an item is its next version, and moves no pin
export function addVersion(it, { name, size, by, at, content = null, change = 'Replaced' }) {
  const v = String(Math.max(0, ...it.versions.map((x) => Number(x.v))) + 1);
  return { ...it, versions: [...it.versions, version(v, { base: baseName(name), size, by, at, content, change })] };
}
export function fileFromSlot(p, slot, f, taken, kept) {
  const item = newFile({ name: f.name, size: f.size, project: p.id, by: f.addedBy, taken, kept, source: { kind: 'slot', slot, by: f.addedBy, at: f.addedAt } }, f.addedAt);
  return { item, ref: `file:${item.id}@1` };
}
// a file attached to a slot of the project (store.js attachFile): a new item, or the next version of the one with that name
export function attachToSlot(d, p, slot) {
  const f = p.files[slot], same = Object.values(d.files ?? {}).find((x) => x.scope?.id === p.id && x.name === baseName(f.name));
  if (!same) { const r = fileFromSlot(p, slot, f, Object.keys(d.files ??= {}), d.fileText?.[f.name] != null); d.files[r.item.id] = r.item; f.ref = r.ref; return; }
  const it = latestOf(same).size === f.size ? same : addVersion(same, { name: f.name, size: f.size, by: f.addedBy, at: f.addedAt });
  d.files[same.id] = it;
  f.ref = `file:${it.id}@${latestOf(it).v}`;
}
export const textOfFile = (d, v) => v?.content ?? (v?.kept ? d.fileText?.[v.kept] ?? null : null);

// ---------- what a page may show of it ----------
export function csvRows(text, sep = ',') {
  const rows = [[]];
  let cell = '', quoted = false;
  const s = String(text).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}
export function previewOf(d, it, v, { most = 200 } = {}) {
  const x = versionAt(it, v) ?? latestOf(it), text = textOfFile(d, x), ext = extOf(x.name);
  if (text == null || !TEXT.includes(typeOf(x.name))) return { kind: 'none', name: x.name, size: x.size, why: TEXT.includes(typeOf(x.name)) ? 'sk.file.noText' : 'sk.file.notText' };
  if (ext === 'csv' || ext === 'tsv') { const [head = [], ...rows] = csvRows(text, ext === 'tsv' ? '\t' : ','); return { kind: 'table', head, rows: rows.slice(0, most), more: Math.max(0, rows.length - most) }; }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return { kind: typeOf(x.name) === 'code' ? 'code' : 'text', lines: lines.slice(0, most), more: Math.max(0, lines.length - most) };
}

// the version of a file with this name that the project has, newest first
export function findFile(d, p, name) {
  const base = baseName(name).toLowerCase();
  for (const it of inScope(d, p, ['file'])) { const v = versionsOf(it).findLast((x) => x.name.toLowerCase() === base); if (v) return { kind: 'file', id: it.id, version: v.v }; }
  return null;
}
