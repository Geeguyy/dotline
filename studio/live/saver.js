// What was changed by hand on its way to the server: one press after the other, each on the revision the one before it gave. No DOM and no store here: tested without a browser.
// post(project, item) → the server's answer · tell(project): how the saving stands has changed · done(project): all of it is kept · lost(project, items, error): refused, and what came after it was not sent.
// Touchstone that does not answer is no refusal: the item stays and is sent again, with the same mark, so that one that did arrive is not done twice.
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const AWAY = 'dotline does not answer. Your change stays on this page and is sent again by itself.';
export function saver({ post, tell = () => {}, done = () => {}, lost = () => {}, away = () => {}, wait = 2000 }) {
  const all = new Map(), of = (p) => all.get(p) ?? all.set(p, { q: [], out: false, why: null, no: 0 }).get(p);
  async function run(p) {
    const s = of(p); if (s.out) return; s.out = true;
    while (s.q.length) {
      const it = s.q[0]; let answer;
      try { answer = await post(p, it); } catch (e) {
        if (e.away) { const first = !s.why; s.why = AWAY; tell(p); if (first) away(p, AWAY); await pause(wait); continue; }
        const items = s.q.splice(0); s.out = false; s.no += 1; s.why = items.some((x) => x.sort !== 'turn') ? e.message : null; lost(p, items, e); return;
      }
      s.q.shift(); s.no += 1; s.why = null; it.kept?.(answer);
    }
    s.out = false; tell(p); done(p);
  }
  return {
    add(p, it) { const s = of(p); s.q.push(it); s.no += 1; if (!s.q[0].away) tell(p); run(p); },
    busy: (p) => of(p).q.length > 0, any: () => [...all.values()].some((s) => s.q.length > 0), turning: (p) => of(p).q.some((x) => x.sort === 'turn'),
    /** counts every press and every answer: what was read before the last of them is not the newest */
    no: (p) => of(p).no,
    /** null: kept · { state: 'saving' } · { state: 'bad', why } */
    state: (p) => { const s = of(p); return s.why ? { state: 'bad', why: s.why, trying: s.q.length > 0 } : s.q.length ? { state: 'saving' } : null; },
  };
}
