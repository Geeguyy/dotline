// The named actions of Project Brain, Skills, files and the App landing (store.js runs them on a copy of the data). The life of an item is in
// versions.js; here is who may do it, the line it writes, and the words of its undo. A question asked is a record and is never undone.
import * as V from './versions.js';
import { inScope, mayEdit, mayApprove } from './scope.js';
import { rename, titleTaken, freeId, toKept, unlink } from './links.js';
import { newAsk } from './search.js';
import { makeProposal, accept, refuse } from './proposals.js';
import { importSkill, blankSkill } from '../skills/skill.js';
import { newFile, addVersion, baseName } from '../skills/files.js';
import { chooseVersion } from '../appws/workspaces.js';
import { latestOf } from '../resources.js';
import { removalOf, testFilesOf } from './remove.js';
import { setOf, setLatest } from '../testing/sets.js';
import { w } from '../words.js';

const now = () => new Date().toISOString();
const STORE = { brain: 'brain', skill: 'skills', file: 'files' };
export const PLACE = { brain: 'note', skill: 'skill', file: 'file' };
function log(d, project, text, ref) { d.seq += 1; d.activity.push({ id: `act-${d.seq}`, project, at: now(), who: d.me, kind: 'change', text, ref }); }
const no = (key, vars) => ({ error: w(key, vars), label: '', undo: false });
const who = (d, id) => d.people?.[id]?.name ?? id ?? '';

// one item changed: may this person, does the state allow it, then the item, its line and its undo
function change(d, { project, kind = 'brain', id }, fn, { said, decides = false }) {
  const p = d.projects[project], it = d[STORE[kind]]?.[id];
  if (!it) return no('br.no.gone');
  const may = (decides ? mayApprove : mayEdit)(d, it, p);
  if (!may.ok) return no(may.why, { who: who(d, may.who) });
  const next = fn(it, p);
  if (next.error) return no(next.error);
  if (next === it) return { same: true, label: '' };
  d[STORE[kind]][id] = next;
  const vars = { name: next.name, v: latestOf(next)?.v ?? '' };
  if (said) log(d, project, w(`act.br.${said}`, vars), { kind: PLACE[kind], id });
  return { label: w(`undo.br.${said ?? 'set'}`, vars) };
}
const by = (d) => ({ by: d.me, at: now() });
const maker = (d, p) => ['owner', 'editor'].includes(p.roles?.[d.me]) && !p.archived;

// a case leaves or comes back as a new version of its set, an evaluator goes off or on as a new version of itself: no old version moves
function setCaseOut(d, p, id, does) {
  const set = setOf(d, p), last = setLatest(set), c = last.cases.find((x) => x.id === id), change = w(`cs.ch.${does === 'delete' ? 'removed' : 'retired'}`, { id });
  set.versions.push({ v: last.v + 1, at: now(), by: d.me, change, cases: structuredClone(last.cases.filter((x) => x.id !== id)), retired: [...(last.retired ?? []), ...(does === 'delete' ? [] : [structuredClone(c)])] });
  log(d, p.id, w('act.cs.saved', { change, v: last.v + 1 }), { kind: 'case', id });
  return { label: '', undo: false, does, v: last.v + 1 };
}
function setCaseBack(d, p, id) {
  const set = setOf(d, p), last = setLatest(set), c = last?.retired?.find((x) => x.id === id), change = w('cs.ch.back', { id });
  if (!c) return no('br.no.gone');
  set.versions.push({ v: last.v + 1, at: now(), by: d.me, change, cases: [...structuredClone(last.cases), structuredClone(c)].sort((a, b) => a.id.localeCompare(b.id)), retired: last.retired.filter((x) => x.id !== id) });
  log(d, p.id, w('act.cs.saved', { change, v: last.v + 1 }), { kind: 'case', id });
  return { label: '', undo: false, v: last.v + 1 };
}
function evalOnOff(d, p, id, off) {
  const e = d.evaluators[p.id]?.find((x) => x.id === id), last = e?.versions.at(-1);
  if (!last || !!last.off === off) return no('rm.no.changed');
  const { off: was, ...rest } = structuredClone(last);
  e.versions.push({ ...rest, v: last.v + 1, at: now(), by: d.me, change: off ? 'off' : 'on', ...(off ? { off: true } : {}) });
  log(d, p.id, w('act.rm.evaluator', { name: e.name, v: last.v + 1, what: w(off ? 'ev2.ch.off' : 'ev2.ch.on') }), { kind: 'evaluator', id });
  return { label: '', undo: false, does: 'disable', v: last.v + 1 };
}

export const brainActions = {
  brNew(d, { project, name, type = 'note', content = '', tags = [], source }) {
    const p = d.projects[project], notes = inScope(d, p);
    if (!maker(d, p)) return no('br.ro.role');
    const t = rename({ name: '' }, name ?? '');
    if (t.error) return no(t.error);
    if (titleTaken(notes, t.name)) return no('br.no.taken', { name: t.name });
    const id = freeId(Object.keys(d.brain), t.name);
    d.brain[id] = V.newItem({ id, type, name: t.name, scope: { level: 'project', id: project }, owner: d.me, source: source ?? { kind: 'person', ...by(d) }, tags, content: d.live ? content : toKept(content, notes) }, now());
    log(d, project, w('act.br.made', { name: t.name }), { kind: 'note', id });
    return { label: w('undo.br.made', { name: t.name }), id };
  },
  brApprove: (d, x) => change(d, x, (it) => V.approve(it, { ...by(d), change: x.change }), { said: 'approved', decides: true }),
  brDiscard: (d, x) => change(d, x, (it) => V.discard(it), { said: 'discarded' }),
  brReject: (d, x) => change(d, x, (it) => { const r = refuse(it, { ...by(d), why: x.why }); return r.error ? r : r.items[0]; }, { said: 'rejected', decides: true }),
  brRevoke: (d, x) => change(d, x, (it) => V.revoke(it, { ...by(d), why: x.why }), { said: 'revoked', decides: true }),
  brAside: (d, x) => change(d, x, (it) => V.aside(it, by(d)), { said: x.kind === 'skill' ? 'retired' : 'archived' }),
  brBack: (d, x) => change(d, x, (it) => V.bringBack(it), { said: 'back' }),
  brRename: (d, x) => change(d, x, (it, p) => (titleTaken(inScope(d, p, [x.kind ?? 'brain']), x.name, it.id) ? { error: 'br.no.takenPlain' } : rename(it, x.name)), { said: 'renamed' }),
  brSet: (d, x) => change(d, x, (it) => ({ ...it, ...(x.type ? { type: x.type } : {}), ...(x.tags ? { tags: [...new Set(x.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] } : {}) }), {}),
  brConflict(d, { project, a, b, on = true }) {
    const p = d.projects[project], x = d.brain[a], y = d.brain[b];
    if (!x || !y || !mayEdit(d, x, p).ok) return no('br.no.gone');
    const pair = V.setConflict(x, y, on);
    if (pair.error) return no(pair.error);
    for (const it of pair) d.brain[it.id] = it;
    return { label: w(on ? 'undo.br.conflict' : 'undo.br.agree', { name: x.name }) };
  },
  // from a message, a run or a verdict: a proposal, nothing more
  brPropose(d, { project, ...x }) {
    const p = d.projects[project];
    if (!maker(d, p)) return no('br.ro.role');
    const notes = inScope(d, p), r = makeProposal({ ...x, id: freeId(Object.keys(d.brain), x.name || 'note'), project, notes }, by(d));
    if (r.error) return no(r.error);
    if (!x.changes?.how || x.changes.how === 'beside') if (titleTaken(notes, r.item.name)) return no('br.no.taken', { name: r.item.name });
    d.brain[r.item.id] = r.item;
    log(d, project, w('act.br.proposed', { name: r.item.name }), { kind: 'note', id: r.item.id });
    return { label: w('undo.br.proposed', { name: r.item.name }), id: r.item.id };
  },
  brAccept(d, { project, id, text = null }) {
    const p = d.projects[project], it = d.brain[id];
    if (!it) return no('br.no.gone');
    const may = mayApprove(d, it, p);
    if (!may.ok) return no(may.why, { who: who(d, may.who) });
    const r = accept(it, { ...by(d), text, notes: inScope(d, p) });
    if (r.error) return no(r.error);
    for (const x of r.items) d.brain[x.id] = x;
    const vars = { name: it.name, v: latestOf(d.brain[id]).v };
    log(d, project, w('act.br.approved', vars), { kind: 'note', id });
    return { label: w('undo.br.approved', vars) };
  },
  // the one press that takes something away. It asks the rule again: what was free a minute ago may be used by now
  rmDo(d, { project, kind, id, does }) {
    const p = d.projects[project], r = removalOf(d, p, { kind, id });
    if (!r.may.ok) return no(r.may.why, { who: who(d, r.may.who) });
    if (does && does !== r.does) return no('rm.no.changed');
    const vars = { name: r.name, id };
    const done = (key, ref) => { log(d, project, w(`act.rm.${key}`, vars), ref); return { label: w(`undo.rm.${key}`, vars), does: r.does }; };
    if (STORE[kind]) {
      if (r.does !== 'delete') { const out = brainActions.brAside(d, { project, kind, id }); return out.error ? out : { ...out, does: r.does }; }
      delete d[STORE[kind]][id];
      return done('delete', null);
    }
    if (kind === 'testfile') {
      const s = testFilesOf(d, p).find((x) => x.id === id);
      p.testFiles = testFilesOf(d, p).filter((x) => x.id !== id);
      if (r.does === 'detach') (p.testFilesOff ??= []).push(s);
      return done(r.does, null);
    }
    if (kind === 'question') {
      const l = d.brainQuestions[project];
      d.brainQuestions[project] = r.does === 'delete' ? l.filter((x) => x.id !== id) : l.map((x) => (x.id === id ? { ...x, retired: { by: d.me, at: now() } } : x));
      return done(r.does, null);
    }
    if (kind === 'case') return setCaseOut(d, p, id, r.does);
    if (kind === 'evaluator') return evalOnOff(d, p, id, true);
    return no('rm.no.record');
  },
  // and back again, where it was put aside and not deleted
  rmBack(d, { project, kind, id }) {
    const p = d.projects[project];
    if (!maker(d, p)) return no('rm.no.role');
    if (STORE[kind]) return brainActions.brBack(d, { project, kind, id });
    if (kind === 'testfile') { const s = p.testFilesOff?.find((x) => x.id === id); if (!s) return no('br.no.gone'); p.testFilesOff = p.testFilesOff.filter((x) => x !== s); p.testFiles = [...testFilesOf(d, p), s]; return { label: w('undo.rm.attach', { name: s.name }) }; }
    if (kind === 'question') { d.brainQuestions[project] = d.brainQuestions[project].map((x) => { if (x.id !== id) return x; const { retired, ...q } = x; return q; }); return { label: w('undo.rm.back', { name: id }) }; }
    if (kind === 'case') return setCaseBack(d, p, id);
    if (kind === 'evaluator') return evalOnOff(d, p, id, false);
    return no('br.no.gone');
  },
  // the words stay, the tie goes: written into the working draft, so no version is touched
  brUnlink: (d, x) => change(d, x, (it, p) => V.edit(it, unlink(V.textOf(it), x.to, d.brain[x.to]?.name ?? x.to), by(d)), { said: 'unlinked' }),
  brKeepAsk(d, { project, result, thread = null, msg = null, question = null }) {
    d.askSeq = (d.askSeq ?? 0) + 1;
    const rec = { ...newAsk({ seq: d.askSeq, project, result, ...by(d), thread, question }), ...(msg ? { msg } : {}) };
    (d.asks ??= []).push(rec);
    return { label: '', undo: false, id: rec.id };
  },

  skImport(d, { project, text, fileName }) {
    const p = d.projects[project];
    if (!maker(d, p)) return no('br.ro.role');
    const r = importSkill({ text, fileName, project, by: d.me, taken: Object.keys(d.skills) }, now());
    if (r.error) return no(r.error);
    if (titleTaken(inScope(d, p, ['skill']), r.item.name)) return no('sk.no.taken', { name: r.item.name });
    d.skills[r.item.id] = r.item;
    log(d, project, w('act.sk.imported', { name: r.item.name, file: fileName }), { kind: 'skill', id: r.item.id });
    return { label: w('undo.sk.imported', { name: r.item.name }), id: r.item.id };
  },
  skNew(d, { project, name }) {
    const p = d.projects[project], t = rename({ name: '' }, name ?? '');
    if (!maker(d, p)) return no('br.ro.role');
    if (t.error) return no(t.error);
    if (titleTaken(inScope(d, p, ['skill']), t.name)) return no('sk.no.taken', { name: t.name });
    const it = blankSkill({ name: t.name, project, by: d.me, taken: Object.keys(d.skills) }, now());
    d.skills[it.id] = it;
    log(d, project, w('act.br.made', { name: t.name }), { kind: 'skill', id: it.id });
    return { label: w('undo.br.made', { name: t.name }), id: it.id };
  },
  // a file chosen on the page: its name and size, and its text when it is text; read in this browser only
  flAdd(d, { project, name, size, text = null }) {
    const p = d.projects[project];
    if (!maker(d, p)) return no('br.ro.role');
    const same = inScope(d, p, ['file']).find((f) => f.scope?.level === 'project' && f.name.toLowerCase() === baseName(name).toLowerCase());
    const it = same ? addVersion(same, { name, size, content: text, ...by(d) }) : newFile({ name, size, project, by: d.me, taken: Object.keys(d.files), content: text }, now());
    d.files[it.id] = it;
    log(d, project, w('act.attached', { name: it.name }), { kind: 'file', id: it.id });
    return { label: w('undo.attached', { name: it.name }), id: it.id };
  },
  awVersion(d, { project, version }) {
    const r = chooseVersion(d.projects[project], version);
    if (r.error) return no(r.error);
    d.projects[project] = r;
    return { label: w('undo.aw.version') };
  },
};

// (in the live app the server keeps links by their titles, as they are written)
// Typing in a note or a Skill writes its working draft at once (store.js writeSilent), so a reload loses no word and no version is touched
export function typeDraft(d, { project, kind = 'brain', id, text }) {
  const p = d.projects[project], it = d[STORE[kind]]?.[id];
  if (!it || !mayEdit(d, it, p).ok) return;
  const next = V.edit(it, kind === 'brain' && !d.live ? toKept(text, inScope(d, p)) : text, by(d));
  if (!next.error) d[STORE[kind]][id] = next;
}
