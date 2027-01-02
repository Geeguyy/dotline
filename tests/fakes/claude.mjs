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
// with pictures it does as the real one was seen to do (2.1.309, asked against a server of our own): a picture that it cannot open becomes a line of words, and one that the AI refuses is left out of a second question. Both end in an answer as any other
if (args.includes('stream-json')) {
  console.log(JSON.stringify({ type: 'system', subtype: 'init' })); const opens = (x) => x.type !== 'image' || x.source.media_type !== 'image/png' || Buffer.from(x.source.data, 'base64').toString('latin1', 12, 16) === 'IHDR';
  const { message } = JSON.parse(said); if (args.includes('--replay-user-messages')) console.log(JSON.stringify({ type: 'user', message: { ...message, content: message.content.map((x) => (opens(x) ? x : { type: 'text', text: '[Image could not be processed: Unable to resize image]' })) } }));
  if (fs.existsSync(path.join(home, 'refuse-picture'))) console.log(JSON.stringify({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'API Error: an image in the conversation could not be processed and was removed.' }] } }));
}
console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: answer, usage: { input_tokens: 200, output_tokens: 30 }, modelUsage: { [model]: {} } }));
