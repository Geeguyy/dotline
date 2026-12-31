// What a person is typing in a form, while the thing it is about may change under it (another tab, somebody else): a field they did not touch follows the newest, one they wrote in stays as they wrote it.
const starts = new WeakMap(), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null), plain = (x) => x && typeof x === 'object' && !Array.isArray(x);
function follow(f, start, fresh) { for (const k of Object.keys(fresh)) { if (same(start[k], fresh[k])) continue; if (plain(f[k]) && plain(start[k]) && plain(fresh[k])) { follow(f[k], start[k], fresh[k]); continue; } if (same(f[k], start[k])) f[k] = structuredClone(fresh[k]); start[k] = structuredClone(fresh[k]); } }
/** the fields being edited under this key, begun from fresh */
export function typed(store, key, fresh) {
  const f = (store[key] ??= structuredClone(fresh));
  if (starts.has(f)) follow(f, starts.get(f), fresh); else starts.set(f, structuredClone(fresh));
  return f;
}
/** the form as it is sent: the page is drawn with the change at once, and a refusal gives back these words, not the ones that were drawn */
export function asSent(f) { const x = structuredClone(f); if (starts.has(f)) starts.set(x, structuredClone(starts.get(f))); return x; }
/** the server refused a save whose form was closed: the form that sent it takes its words back */
export const onUnsaved = (types, f) => addEventListener('studio:unsaved', (e) => { if (types.includes(e.detail.type)) f(e.detail); });
