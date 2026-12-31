// Our own small MCP client: it starts "node mcp.ts" as Claude or Codex would, speaks JSON-RPC on its stdin and stdout, and does a job of the company step by step. No settings of any real client are read or changed.
// Its thinking is a function: scripted in the tests, or with --brain=claude-local one real call for each step, inside a share somebody gave (server/ai/realCalls.ts).
//   DOTLINE_URL=... DOTLINE_MCP_KEY=... node tests/fakes/mcpClient.ts --app=<id> --inputs='<json>' [--file=<field>:<path>] [--brain=claude-local --config=<folder with config.json> --count=<folder of the count>]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ROOT, loadConfig } from '../../server/config.ts';
import { createLlm } from '../../server/llm.ts';
import { standInProvider } from '../../server/ai/standIn.ts';

/** what the client is given for one step, and what it hands back */
export type Step = { turn: string; instructions: string; content: string; answer_schema: any };
export type Brain = (step: Step) => Promise<Record<string, unknown>> | Record<string, unknown>;

export function mcpClient(url: string, key: string, name = 'pretend-ai', version = '1.0') {
  const child = spawn(process.execPath, [path.join(ROOT, 'mcp.ts')], { env: { ...process.env, DOTLINE_URL: url, DOTLINE_MCP_KEY: key }, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (m: any) => void>();
  readline.createInterface({ input: child.stdout }).on('line', (line) => { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  let next = 1;
  const request = (method: string, params: unknown = {}) => new Promise<any>((resolve) => { const id = next++; waiting.set(id, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  /** one tool: its answer as data, or { refused, message, tell_the_person } */
  const call = async (tool: string, args: object = {}): Promise<any> => { const { result } = await request('tools/call', { name: tool, arguments: args }); try { return JSON.parse(result.content[0].text); } catch { return { text: result.content[0].text, isError: result.isError }; } };
  const start = async () => { const r = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version } }); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`); return r.result; };
  /** does every step that is due, until something else is: a person, a question, the machine, or the end */
  const steps = async (job: string, brain: Brain, seen: Step[] = []) => {
    for (let now = await call('step_next', { job }); ; now = await call('step_next', { job })) { if (now.state !== 'step_due') return { now, seen }; seen.push(now); const done = await call('step_submit', { job, turn: now.turn, answer: await brain(now) }); if (done.refused) return { now: done, seen }; }
  };
  return { request, call, start, steps, close: () => { child.kill(); } };
}

/** scripted: the words of the notes, by plain code, as the stand-in of the app answers (it is no AI, and says so) */
export const plainBrain: Brain = async (step) => {
  const has = (k: string) => Object.hasOwn(step.answer_schema.properties, k), purpose = has('sentences') ? 'draft-cited' : has('marks') ? 'step-sort' : has('questions') ? 'step-ask' : has('risk') ? 'risk' : has('result') ? 'judge' : 'step';
  if (purpose === 'judge') return { result: 'pass', reason: 'scripted' };
  const { answer } = await standInProvider().ask({ purpose, system: step.instructions, prompt: step.content, schema: step.answer_schema, model: '', effort: '', recordKey: '' });
  return Object.fromEntries(Object.entries(answer).filter(([k]) => has(k)));
};
/** a real AI thinks: one call for each step, counted against the share before it goes out */
export function realBrain(configDir: string, countDir: string, onCall: (n: number, tokens: number, ms: number) => void = () => {}): Brain {
  const llm = createLlm(loadConfig({ localDir: configDir, dataDir: countDir })); let n = 0;
  return async (step) => { const r = await llm.ask({ purpose: 'step', system: step.instructions, prompt: step.content, schema: step.answer_schema, model: 'claude-sonnet-5-6', effort: 'low', recordKey: '', route: { brand: 'claude', way: 'account' } }); onCall(++n, r.tokensIn + r.tokensOut, r.ms); return r.answer; };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), url = process.env.DOTLINE_URL ?? '', ai = mcpClient(url, process.env.DOTLINE_MCP_KEY ?? '', 'touchstone-test-client');
  const real = opt('brain') === 'claude-local', brain = real ? realBrain(opt('config')!, opt('count')!, (n, tokens, ms) => console.log(`real call ${n}: ${tokens} tokens, ${ms} ms`)) : plainBrain;
  try {
    await ai.start();
    const { apps } = await ai.call('apps_list'), app = apps?.find((a: any) => a.app === opt('app')), inputs = JSON.parse(opt('inputs') ?? '{}');
    if (!app) throw new Error(`not among the apps of this key: ${JSON.stringify(apps)}`);
    if (opt('file')) { const [field, file] = [opt('file')!.split(':')[0], opt('file')!.split(':').slice(1).join(':')], slot = await ai.call('file_slot', { app: app.app, field, name: path.basename(file) }); inputs[field] = ((await (await fetch(slot.url, { method: 'PUT', body: fs.readFileSync(file) })).json()) as any).file_id; }
    const begun = await ai.call('job_start', { app: app.app, schema_version: app.schema_version, inputs });
    if (begun.refused) throw new Error(JSON.stringify(begun));
    const { now, seen } = await ai.steps(begun.job, brain);
    console.log(JSON.stringify({ ...now, steps_done: seen.length }, null, 2));
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; } finally { ai.close(); }
}
