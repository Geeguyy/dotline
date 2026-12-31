// What this app is in the middle of for a project: the writes that came in and were not answered yet. A project that is put away, or deleted, waits for them (studio/archive.ts): one that thinks for a minute
// (the Architect, a test) would else write into a project that rests, or into a folder that is gone. What goes on without a request has a row or a mark of its own, which is looked at beside this.
import type { Db } from './db.ts';

const inside = new WeakMap<Db, Map<number, { project: string; path: string }>>();
let no = 0;
/** a write of this project begins. → what ends it */
export function enter(db: Db, projects: string[], path: string): () => void {
  const all = inside.get(db) ?? inside.set(db, new Map()).get(db)!, mine = projects.map((project) => { all.set(++no, { project, path }); return no; });
  return () => { for (const n of mine) all.delete(n); };
}
/** the addresses of this project that are being answered now */
export const answering = (db: Db, project: string): string[] => [...(inside.get(db)?.values() ?? [])].filter((x) => x.project === project).map((x) => x.path);
