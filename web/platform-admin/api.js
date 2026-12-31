// The one way the pages talk to the server: this app's own addresses, nothing outside. A refusal comes back as an error with the sentence of the server in English where it is known (words.js say).
import { say, w } from './words.js';

let person = null, onOut = () => {};
export const signedIn = (id) => { person = id; };
export const whenSignedOut = (f) => { onOut = f; };
export async function api(method, path, body = method === 'GET' ? undefined : {}) {
  let res;
  try { res = await fetch(path, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(person === null ? {} : { 'x-touchstone-user': String(person) }) }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw Object.assign(new Error(w('shell.away')), { away: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = Object.assign(new Error(say(data.error ?? `${res.status}`)), { status: res.status, said: data.error ?? '' }); if (res.status === 401 && !path.startsWith('/api/login')) onOut(); throw e; }
  return data;
}
const rowsOf = (t) => api('GET', `/api/owner/db/${t}`).then((x) => x.rows);
/** all that the pages share, read together so that no two of them disagree */
export async function readAll() {
  const [map, link, uses, versions, subs, stops, schema] = await Promise.all([api('GET', '/api/owner/agents'), api('GET', '/api/owner/lab-link'), rowsOf('app_agent_set_uses'), rowsOf('app_agent_versions'), rowsOf('app_subagents'), rowsOf('app_agent_stops'), rowsOf('schema_version')]);
  return { map, link, uses, versions, subs, stops, setSince: schema.find((x) => x.id === '082')?.at ?? null, at: new Date().toISOString() };
}
/** how the parts stand now (pages/health.js). A server that does not answer in 10 seconds has not answered: the card must not wait on an old colour */
export const readHealth = () => Promise.race([api('GET', '/api/owner/runtime-health'), new Promise((_, no) => { setTimeout(() => no(new Error(w('shell.away'))), 10_000); })]);
/** the runs of every agent the app has, newest first: the server gives them by agent, 50 of each at most. calls: each agent's own page, with its calls counted by day and by version; an agent whose page does not open is left out */
export async function readRuns(agents) {
  const [all, pages] = await Promise.all([Promise.all(agents.map((a) => api('GET', `/api/owner/agents-runs?agent=${encodeURIComponent(a)}&days=90`))), Promise.all(agents.map((a) => api('GET', `/api/owner/agents/${encodeURIComponent(a)}`).then((x) => [a, x], () => null)))]);
  return { calls: new Map(pages.filter(Boolean)), runs: all.flatMap((x) => x.runs).sort((a, b) => (a.at < b.at ? 1 : -1)), more: all.some((x) => x.more), cut: new Set(agents.filter((_, i) => all[i].more)) };
}
