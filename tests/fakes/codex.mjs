#!/usr/bin/env node
// A pretend Codex CLI for tests. It keeps what it was asked in $CODEX_HOME/calls.jsonl.
// A file "logged-out" in $CODEX_HOME makes it say it is not signed in.
import fs from 'node:fs';
import path from 'node:path';
const home = process.env.CODEX_HOME;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(home, 'calls.jsonl'), JSON.stringify(args) + '\n');
const level = (e) => ({ effort: e });
if (args[0] === '--version') { console.log('codex-cli 0.0.1'); process.exit(0); }
if (args[0] === 'login' && path.basename(home) === 'config') { const { pretendSignIn } = await import('./signIn.mjs'); await pretendSignIn(args, home, 'codex'); } // the app's own folder (server/ai/connection.ts)
if (args[0] === 'login') {
  if (fs.existsSync(path.join(home, 'logged-out'))) { console.log('Not logged in'); process.exit(1); }
  console.log('Logged in using ChatGPT');
} else if (args[0] === 'debug') {
  console.log(JSON.stringify({ models: [
    { slug: 'gpt-test-big', display_name: 'GPT Test Big', visibility: 'list', supported_in_api: true, default_reasoning_level: 'medium', supported_reasoning_levels: ['low', 'medium', 'high'].map(level) },
    { slug: 'gpt-test-small', display_name: 'GPT Test Small', visibility: 'list', supported_in_api: false, default_reasoning_level: 'low', supported_reasoning_levels: ['low', 'medium'].map(level) },
    { slug: 'gpt-hidden', visibility: 'hide', supported_reasoning_levels: ['low'].map(level) },
  ] }));
} else if (args[0] === 'exec') {
  const prompt = fs.readFileSync(0, 'utf8');
  const out = args[args.indexOf('-o') + 1];
  const answer = JSON.parse(fs.readFileSync(path.join(home, 'answer.json'), 'utf8'));
  fs.writeFileSync(out, JSON.stringify(answer));
  fs.writeFileSync(path.join(home, 'last-prompt.txt'), prompt);
  console.log(JSON.stringify({ type: 'thread.started' }));
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message' } }));
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 321, output_tokens: 45 } }));
}
