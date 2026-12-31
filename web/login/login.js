// The pages in front of the app: setup, only while the app has nobody yet, and sign in. The server decides which of them opens (server/app.ts doorOf); this page asks it what to show and sends what was typed.
import { ask, away, card, CONNECT, enter, field } from './parts.js';

const query = new URLSearchParams(location.search);
/** ready: the account was just made here, so the last step of setup comes next. said: why whoever was signed in is not any more */
function signIn(ready, said) {
  const fields = { username: field('username', 'User name', { auto: 'username' }), password: field('password', 'Password', { type: 'password', auto: 'current-password' }) };
  card({ title: 'Sign in', said, note: ready ? 'Your account is ready. Sign in to go on.' : null, fields, go: 'Sign in', busy: 'Signing in', needs: { username: 'Write your user name.', password: 'Write your password.' },
    send: async (x) => { let me; try { me = await ask('POST', '/api/login', x); } catch (e) { throw e.status === 401 ? new Error('The user name or the password is not right.') : e; } if (ready && me.operator && me.role === 'owner') location.replace(CONNECT); else await enter(me); } });
}
/** Steps 1 to 3 are one page. What was typed is in its fields and nowhere else, so a refresh begins again; the account is made in one press at the end, all or nothing (server/setup.ts) */
function setup() {
  const secret = field('secret', 'Setup secret', { help: 'It is in a file on this computer. The terminal where dotline was started shows the command that prints it.' }), company = field('company', 'Company or workspace', { auto: 'organization', help: 'Your workflows are kept under this name.' });
  const person = { name: field('name', 'Your name', { auto: 'name' }), username: field('username', 'User name', { auto: 'username', help: 'You sign in with it: 3 to 40 of a-z, 0-9, dot, dash or underscore.' }), password: field('password', 'Password', { type: 'password', auto: 'new-password', help: 'At least 10 characters. There is no way to get it back, so keep it safe.' }) };
  const sized = (x) => x.trim().length >= 2 && x.trim().length <= 60, typed = () => Object.fromEntries(Object.entries({ secret, ...person, company }).map(([k, f]) => [k, f.el.value]));
  const send = async (path, body) => { try { return await ask('POST', path, body); } catch (e) { if (e.code === 'setup_closed') { location.replace('/login'); return null; } throw e; } };
  const STEPS = [
    { title: 'Set up dotline', lead: 'First, show that this computer is yours. The secret works once.', fields: { secret }, needs: { secret: 'Copy the secret from the file.' }, go: 'Continue', busy: 'Checking', send: async (x) => { if (await send('/api/setup/check', x)) show(1); } },
    { title: 'Create your account', lead: 'The one account that runs this app. It opens Platform Admin and Engineering.', fields: person, needs: { name: 'Write your name.', username: 'Choose a user name.', password: 'Choose a password.' }, go: 'Continue', busy: 'Checking',
      rules: { name: (x) => (sized(x) ? null : 'Write your name, 2 to 60 characters.'), username: (x) => (/^[a-z][a-z0-9._-]{2,39}$/.test(x.trim().toLowerCase()) ? null : 'Use 3 to 40 of a-z, 0-9, dot, dash or underscore, and begin with a letter.'), password: (x) => (x.length >= 10 ? null : 'Use at least 10 characters.') }, send: async () => show(2) },
    { title: 'Name your workspace', lead: 'Nothing is kept until you press Create account.', fields: { company }, needs: { company: 'Write the name of the company or workspace.' }, rules: { company: (x) => (sized(x) ? null : 'Use 2 to 60 characters.') }, go: 'Create account', busy: 'Creating your account', send: finish },
  ];
  const show = (i, wrong) => card({ ...STEPS[i], wide: true, step: i + 1, back: i ? () => show(i - 1) : null, wrong });
  async function finish() {
    const x = typed();
    try { if (!await send('/api/setup', x)) return; } catch (e) { const i = STEPS.findIndex((s) => e.field in s.fields); if (i < 0 || i === 2) throw e; show(i, e); return; }
    // the same sign-in as by hand, with what is still in the fields. If it does not go through, the sign-in page takes over
    try { await ask('POST', '/api/login', { username: x.username, password: x.password }); } catch { location.replace('/login?ready=1'); return; }
    location.replace(CONNECT);
  }
  show(0);
}
/** nopage: the server found somebody signed in who has no page (server/app.ts homeOf) */
const noPage = async () => { const me = await ask('GET', '/api/me').catch(() => null); if (me) try { await enter(me); } catch (e) { return e.message; } return null; };
async function open() { try { if ((await ask('GET', '/api/setup')).open) setup(); else signIn(query.has('ready'), query.has('nopage') ? await noPage() : null); } catch (e) { away(e, open); } }
open();
