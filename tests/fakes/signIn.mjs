// The sign-in of the two pretend programs, in a folder of the app's own (server/ai/connection.ts). It opens no page: a login waits until a test, or whoever plays the browser, writes the file "finish" in its folder ("ok" signs in, anything else fails).
// signed-in: what the folder says of it (subscription | api). broken: the status cannot be read. Everything a real program might print and nobody should ever see again is printed here with the made-up word zorblatt.
import fs from 'node:fs';
import path from 'node:path';
export async function pretendSignIn(args, dir, who) {
  const file = (name) => path.join(dir, name), has = (name) => fs.existsSync(file(name));
  const status = args[1] === 'status';
  if (status) {
    if (has('broken')) { console.log('zorblatt: something else'); process.exit(3); }
    const how = has('signed-in') ? fs.readFileSync(file('signed-in'), 'utf8').trim() : null;
    if (who === 'claude') console.log(JSON.stringify(how ? { loggedIn: true, authMethod: how === 'api' ? 'api_key' : 'claude.ai', email: 'zorblatt@example.com', orgName: 'Zorblatt' } : { loggedIn: false, authMethod: 'none' }));
    else console.log(how ? `Logged in using ${how === 'api' ? 'an API key - zorblatt' : 'ChatGPT'}` : 'Not logged in');
    process.exit(how ? 0 : 1);
  }
  console.log('Open this page to sign in: https://example.com/oauth?state=zorblatt-secret');
  fs.writeFileSync(file('login-pid'), String(process.pid));
  while (!has('finish')) await new Promise((r) => { setTimeout(r, 40); });
  const said = fs.readFileSync(file('finish'), 'utf8').trim(); fs.rmSync(file('finish'));
  if (said !== 'ok') { console.error('zorblatt: refused'); process.exit(1); }
  fs.writeFileSync(file('signed-in'), 'subscription', { mode: 0o600 });
  process.exit(0);
}
