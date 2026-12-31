// The working drafts of notes and Skills on their way to the server (server/studio/words.ts), which is the one that keeps them. This browser holds only what the server has not confirmed yet: typed and not sent, sent and not answered,
// or refused, because somebody else changed the draft since. No DOM and no store here: tested without a browser.
// send(project, body) → the server's answer · local: { get(key), set(key, row | null), all(), fresh() } the rows of this browser · changed(key): how it stands has changed · refused(key, row, error)
import { AWAY, saver } from './saver.js';
export const keyOf = (project, kind, id) => `${project}/${kind}/${id}`;
const KIND = { brain: 'note', skill: 'skill' };
export function drafts({ send, local, me, mark, changed = () => {}, refused = () => {}, away = () => {}, wait = 800, again = 2000 }) {
  const there = new Map(), going = new Set(), timers = new Map(); // there: what the server has · going: a draft that is thrown away and not answered yet
  const own = (key) => { const x = local.get(key); return x && (x.who === undefined || x.who === me()) ? x : null; };
  const save = (row, base) => send(row.project, { what: 'save', kind: KIND[row.kind], id: row.id, name: row.name, content: row.content, seen: row.seen ?? null, begun: row.base ?? null, base, mark: row.mark });
  const saves = saver({
    wait: again, tell: changed, away: (key) => away(key),
    async post(key, it) {
      if (it.what === 'discard') { const now = there.get(key); if (now) await send(now.project, { what: 'discard', kind: KIND[now.kind], id: now.id, base: now.rev }); there.delete(key); going.delete(key); if (own(key)) local.set(key, { ...own(key), rev: null }); return; }
      const now = own(key); it.row ??= now && !now.clash ? { ...now } : null; const row = it.row; if (!row) return;
      if (now && !now.tried?.includes(row.mark)) local.set(key, { ...now, tried: [...(now.tried ?? []), row.mark].slice(-4) });
      // a save of this browser that did arrive, though its answer never came: these words stand on it
      try { await save(row, row.rev ?? null); } catch (e) { if (e.code !== 'words_stale' || !e.rev || !own(key)?.tried?.includes(e.rev)) throw e; await save(row, e.rev); }
      there.set(key, { ...row, rev: row.mark, by: me() }); const next = own(key);
      if (next) local.set(key, next.mark === row.mark ? null : { ...next, rev: row.mark });
    },
    lost(key, items, e) { going.delete(key); const x = own(key); if (x && e.code === 'words_stale' && items[0].what !== 'discard') local.set(key, { ...x, clash: true }); refused(key, x ?? there.get(key) ?? null, e); },
  });
  const flush = (key) => { clearTimeout(timers.get(key)); if (timers.delete(key)) saves.add(key, { what: 'save' }); };
  const plan = (key, ms = wait) => { clearTimeout(timers.get(key)); timers.set(key, setTimeout(() => flush(key), ms)); };
  const self = {
    /** what the server has of a project. since: self.marks() from before it was asked: what was sent or answered meanwhile is newer than this answer */
    read(project, rows, since) {
      const now = new Map(rows.map((r) => { const kind = r.kind === 'note' ? 'brain' : 'skill'; return [keyOf(project, kind, r.id), { project, kind, id: r.id, name: r.name, content: r.content, at: r.at, by: r.by, base: r.begun, seen: r.seen, rev: r.rev, ...(r.seen === null ? { fresh: true } : {}) }]; }));
      for (const key of new Set([...now.keys(), ...[...there].filter(([, x]) => x.project === project).map(([k]) => k)])) if (!saves.busy(key) && saves.no(key) === (since.get(key) ?? 0)) { if (now.has(key)) there.set(key, now.get(key)); else there.delete(key); }
      for (const [key, x] of Object.entries(local.all())) { const s = there.get(key); if (x.project !== project || !s || !own(key)) continue; if (s.rev === x.mark) local.set(key, null); else if (x.tried?.includes(s.rev)) local.set(key, { ...x, rev: s.rev }); }
    },
    marks: () => new Map([...there.keys(), ...Object.keys(local.all())].map((key) => [key, saves.no(key)])),
    /** the drafts of a project as this person has them: their own unsent words before what the server has */
    of(project) { const out = {}; for (const [key, x] of there) if (x.project === project && !going.has(key)) out[key] = x; for (const [key, x] of Object.entries(local.all())) if (x.project === project && own(key)) out[key] = x; return out; },
    /** typed: here at once, on its way soon after the last key */
    write(key, row, ms) { const x = own(key), s = there.get(key); local.set(key, { ...row, rev: x ? x.rev ?? null : s?.rev ?? null, mark: mark(), who: me(), tried: x?.tried ?? [], ...(x?.clash ? { clash: true } : {}) }); if (!x?.clash) plan(key, ms); changed(key); },
    /** thrown away. Of words that were refused only those go, and what the server has stays */
    drop(key) { const x = own(key); clearTimeout(timers.get(key)); timers.delete(key); local.set(key, null); if (x?.clash || (!there.has(key) && !saves.busy(key))) return; going.add(key); saves.add(key, { what: 'discard' }); },
    /** and back again: never over what somebody wrote meanwhile */
    back(key, row) { const s = there.get(key), other = Boolean(row.clash || (s && s.rev !== row.rev && s.rev !== row.mark)); local.set(key, { ...row, rev: s?.rev ?? null, mark: mark(), who: me(), tried: [], clash: other || undefined }); if (!other) plan(key, 0); changed(key); },
    /** refused, and this person wants their own words all the same */
    mine(key) { const x = own(key); if (!x) return; local.set(key, { ...x, clash: undefined, rev: there.get(key)?.rev ?? null, mark: mark(), tried: [] }); plan(key, 0); changed(key); },
    /** null: kept · { state: 'saving' } · { state: 'bad', why, clash, theirs } */
    state(key) { const x = own(key), s = saves.state(key); if (x?.clash) return { state: 'bad', clash: true, theirs: there.get(key) ?? null }; return s?.state === 'bad' && x ? s : x || saves.busy(key) ? { state: 'saving' } : null; },
    flush: () => { for (const key of [...timers.keys()]) flush(key); },
    /** sent, and answered or refused */
    async settled(key) { flush(key); while (saves.busy(key) && saves.state(key)?.why !== AWAY) await new Promise((r) => { setTimeout(r, 30); }); return self.state(key); },
    /** approved: a version now, and no draft */
    gone(key) { there.delete(key); local.set(key, null); },
    /** at the first load: what this browser still holds goes to the server. Words of a moment ago may be on their way from another tab, so they wait a little */
    resume(has) {
      for (const [key, x] of Object.entries(local.all())) {
        if (!own(key) || x.clash || !has(x.project)) continue;
        if (!x.mark) local.set(key, { ...x, mark: mark(), rev: null, tried: [], who: me() });
        const recent = Date.now() - Date.parse(x.at) < 4000; clearTimeout(timers.get(key));
        timers.set(key, setTimeout(() => { local.fresh(key); if (own(key)) flush(key); else { timers.delete(key); changed(key); } }, recent ? 4000 : 0));
      }
    },
  };
  return self;
}
