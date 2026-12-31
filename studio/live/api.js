// The one way the live pages talk to the server: this app's own addresses. A refusal comes back as an error with the server's own sentence and code.
import { say } from './english.js';
let person = null;
export const signedIn = (id) => { person = id; };
export async function api(method, path, body = method === 'GET' ? undefined : {}, project, { keepalive = false } = {}) {
  let res;
  try { res = await fetch(path, { method, ...(keepalive ? { keepalive } : {}), headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(person === null ? {} : { 'x-touchstone-user': String(person) }), ...(project ? { 'x-touchstone-project': project } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw Object.assign(new Error('dotline does not answer. Nothing was sent. Check that it is running, then try again.'), { away: true }); }
  const data = await res.json().catch(() => ({}));
  // signed out, or the session became the other role in another tab: this page is of somebody who is not here now
  if (person !== null && (res.status === 401 || (res.status === 409 && res.headers.get('x-touchstone-person') === 'other'))) location.reload();
  if (!res.ok) throw Object.assign(new Error(say(data.error ?? `The server answered ${res.status}.`)), { status: res.status, code: data.code, stale: data.stale === true, wrong: data.wrong, estimate: data.estimate, look: data.look, rev: data.rev });
  return data;
}
