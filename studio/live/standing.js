// What the server's record lets the pages say of the agent and of a tool (server/studio/standing.ts), in words. No record: that is said, never "Approved" or "In use".
import { dayTime } from '../ui/format.js';

const NOBODY = { agent: 'architect', version: null, builtIn: false, set: null, since: null, by: null, back: false, empty: false, stopped: false };
/** the day with its year: a set may be in use for long */
const when = (iso) => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? String(iso) : dayTime(iso).replace(', ', ` ${at.getFullYear()}, `); };
const by = (x) => (x.by ? ` by ${x.by}` : '');
/** state: inUse only when an Active Set the owner made holds the position with an agent that is not stopped */
export function agentStanding(given) {
  const x = { ...NOBODY, ...given }, unread = !given, state = unread ? 'unread' : x.empty ? 'empty' : x.stopped ? 'stopped' : x.set === null ? 'none' : 'inUse';
  const name = nameOf(x), v = x.version === null ? '—' : String(x.version), since = x.since ? when(x.since) : null;
  const press = since ? `Set ${x.set}, ${x.back ? 'brought back' : 'put in use'} ${since}${by(x)}` : `Set ${x.set}`;
  return {
    ...x, state, name, v, ok: state === 'inUse',
    word: { inUse: 'In use', none: 'No Active Set · Not connected', empty: 'Position empty · Not connected', stopped: 'Stopped · Not connected', unread: 'Not known' }[state],
    short: { inUse: `Set ${x.set}`, none: 'No Active Set', empty: 'Position empty', stopped: 'Stopped', unread: 'Not known' }[state],
    why: { inUse: `${press}. Chosen in Platform Admin.`,
      none: `${since && x.back ? `The app went back to the agents that come with dotline ${since}${by(x)}.` : 'No set of agents was put in use in Platform Admin.'} ${name} ${v} is what would answer Ask and Propose.`,
      empty: `${x.set === null ? 'The agents in use leave' : `Set ${x.set} leaves`} the position of the Architect empty, so nobody answers.`, stopped: `${name} ${v} is stopped in Platform Admin, so nobody answers.`, unread: 'The server did not say which agent answers here.' }[state],
    from: state === 'unread' ? 'Not known' : x.set === null ? 'comes with dotline' : `Platform Admin, Set ${x.set}`,
  };
}
/** the true name of who answers: the one that comes with the code says so; one of another id than its position goes by its own */
export const nameOf = (x) => (x.agent && x.agent !== 'architect' ? x.agent : x.builtIn ? 'Built-in Architect' : 'Architect');
/** the set of a run: one the owner made, or none */
export const setOfRun = (s) => (s.kept === true ? `Set ${s.set}` : s.kept === false ? 'No Active Set' : null);

/** a tool: approved only with the person and the day of it. Else what is known of it */
export function toolStandingOf(t) {
  const s = t.standing ?? {}, at = s.at ? `, ${when(s.at)}` : '', version = /^made:.+@(\d+)$/.exec(t.id ?? '')?.[1];
  const more = { versionSaid: version ? `Version ${version}` : 'No version is kept', usedIn: { code: 'Every project of this server', system: 'Projects the company opened it to', registered: 'Every project of this company', allowed: 'This project' }[s.kind] ?? 'Not known' };
  if (s.kind === 'registered') return { status: 'approved', stands: `Registered${by(s)}${at}`, ...more };
  if (s.kind === 'allowed') return { status: 'approved', stands: `Script allowed${by(s)}${at}`, ...more };
  if (s.kind === 'code') return { status: 'here', stands: 'Comes with dotline', ...more };
  if (s.kind === 'system') return { status: 'here', stands: 'System switched on · Not tested', ...more };
  return { status: 'here', stands: 'On this server · no approval kept', ...more };
}
