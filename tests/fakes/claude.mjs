#!/usr/bin/env node
// A pretend Claude Code CLI for tests. It keeps what it was asked in $HOME/calls.jsonl and answers with $HOME/answer.json.
import fs from 'node:fs';
import path from 'node:path';
// with a settings folder named "config" (the app gives one), that is the "home" beside it, or the folder it stands in: the real home of the machine is never written to
const config = process.env.CLAUDE_CONFIG_DIR, beside = config && path.basename(config) === 'config' ? path.dirname(config) : null;
const home = beside ? (fs.existsSync(path.join(beside, 'home')) ? path.join(beside, 'home') : beside) : process.env.HOME;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(home, 'calls.jsonl'), JSON.stringify(args) + '\n');
if (args[0] === '--version') { console.log('0.0.1 (Pretend Claude Code)'); process.exit(0); }
if (args[0] === 'auth') { fs.writeFileSync(path.join(home, 'home-was'), process.env.HOME); const { pretendSignIn } = await import('./signIn.mjs'); await pretendSignIn(args, process.env.CLAUDE_CONFIG_DIR, 'claude'); }
const said = fs.readFileSync(0, 'utf8');
fs.appendFileSync(path.join(home, 'asked.jsonl'), JSON.stringify({ args, said }) + '\n'); // the whole request, as the program was given it
if (fs.existsSync(path.join(home, 'refuse'))) { console.log(JSON.stringify({ is_error: true, result: `API Error: 401 OAuth token has expired for zorblatt@example.com` })); process.exit(1); }
while (fs.existsSync(path.join(home, 'hold'))) await new Promise((r) => { setTimeout(r, 20); }); // a test looks at the app while an answer is out
// what a proposal still lacks is asked in a form of its own (server/studio/fill.ts): its answers lie in one list, one for each round. None left: an empty answer, as of an AI that mends nothing. 'refuse': the sign-in ended in between
if (args.join(' ').includes('rows of <rows>')) {
  const file = path.join(home, 'answer-fill.json'), all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [], now = all.shift(); if (now !== undefined) fs.writeFileSync(file, JSON.stringify(all));
  if (now === 'refuse') { console.log(JSON.stringify({ is_error: true, result: 'API Error: 401 OAuth token has expired for zorblatt@example.com' })); process.exit(1); }
  if (now?.wait) { while (!fs.existsSync(path.join(home, 'go'))) await new Promise((r) => { setTimeout(r, 20); }); fs.rmSync(path.join(home, 'go')); }
  console.log(JSON.stringify({ is_error: false, structured_output: now ?? {}, usage: { input_tokens: 90, output_tokens: 20 }, modelUsage: { [args[args.indexOf('--model') + 1]]: {} } })); process.exit(0);
}
const question = path.join(home, 'answer-ask.json'); // a question about a draft (server/studio/ask.ts)
// a change of a draft has a form of its own: its answer, when one was laid, lies beside the first
const change = path.join(home, 'answer-change.json'), answer = JSON.parse(fs.readFileSync(args.join(' ').includes('read-only answer') && fs.existsSync(question) ? question : args.join(' ').includes('add-step') && fs.existsSync(change) ? change : path.join(home, 'answer.json'), 'utf8'));
const model = args[args.indexOf('--model') + 1];
if (args.includes('stream-json')) console.log(JSON.stringify({ type: 'system', subtype: 'init' }));
console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: answer, usage: { input_tokens: 200, output_tokens: 30 }, modelUsage: { [model]: {} } }));
