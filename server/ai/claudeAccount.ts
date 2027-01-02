// Claude through the Claude account on this Mac: the Claude Code CLI with every tool switched off.
// It uses a token made with "claude setup-token", read from the file local/config.json points to, and its own empty
// home and config folder: no settings, skills, MCP or memory of this Mac. The token is never shown or logged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { SignIn } from './connection.ts';
import { cleanEnv, runCli, showCommand } from './cli.ts';
import { shareLeft, takeRealCall } from './realCalls.ts';
import type { Provider } from './types.ts';

// the built-in tools, denied by name as well, in case "--tools ''" ever stops meaning none
const DENIED_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', 'Task', 'Agent', 'NotebookEdit', 'TodoWrite', 'Skill', 'SlashCommand'];

/** did the pictures reach the AI? The program says back the message it used: there a picture it could not open is a line of words. One that the AI refused is left out of a second question, after an answer of the program's own. It ends well both times */
function sawAll(out: string, count: number): boolean {
  const said = out.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean), sent = said.find((x) => x.type === 'user')?.message?.content;
  return Array.isArray(sent) && sent.filter((x) => x.type === 'image').length === count && !said.some((x) => x.type === 'assistant' && x.message?.model === '<synthetic>');
}
/** the prompt and its pictures as the one message the program reads from its input */
const withImages = (prompt: string, images: { path: string; type: string }[]): string => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...images.map((x) => ({ type: 'image', source: { type: 'base64', media_type: x.type, data: fs.readFileSync(x.path).toString('base64') } })), { type: 'text', text: prompt }] } })}\n`;

/** signIn: the sign-in the program made itself in a folder of the app (connection.ts), when no token file is set by hand */
export function claudeAccountProvider(config: Config, signIn: () => SignIn | null = () => null): Provider {
  const tokenFile = config.claudeTokenFile;
  return {
    id: 'claude-local',
    async status() {
      const own = tokenFile ? null : signIn();
      if (own) return own.status();
      if (!tokenFile) return { ok: false, reason: 'ยังไม่ได้ตั้งที่อยู่ไฟล์ token ของ Claude ใน local/config.json (claudeTokenFile)' };
      if (!fs.existsSync(tokenFile)) return { ok: false, reason: 'ไม่พบไฟล์ token ของ Claude ตามที่ local/config.json บอก' };
      const left = shareLeft(config, 'claude');
      return left.ok ? { ok: true } : left;
    },
    async ask(request) {
      takeRealCall(config, 'claude'); // counted before it goes out: a call that fails is a call
      const own = tokenFile ? null : signIn(), token = own ? '' : fs.readFileSync(tokenFile as string, 'utf8').trim();
      const home = path.join(config.localDir, 'claude-home');
      fs.mkdirSync(path.join(home, 'config'), { recursive: true, mode: 0o700 });
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dotline-ask-'));
      const schema = JSON.stringify(request.schema);
      const args = [
        '-p', ...(request.images?.length ? ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages'] : ['--output-format', 'json']), '--json-schema', schema,
        '--tools', '', '--disallowedTools', DENIED_TOOLS.join(','),
        '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--disable-slash-commands', '--setting-sources', '',
        '--permission-mode', 'dontAsk', '--no-session-persistence',
        '--system-prompt', request.system, '--effort', request.effort, '--model', request.model,
      ];
      // a message holding "@/some/file" must stay text
      const env = own ? { ...own.env(), LANG: 'en_US.UTF-8', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' } : cleanEnv({ LANG: 'en_US.UTF-8', HOME: home, CLAUDE_CONFIG_DIR: path.join(home, 'config'), CLAUDE_CODE_OAUTH_TOKEN: token, CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' });
      const run = await runCli(config.claudeBin, args, { env, cwd: workDir, input: request.images?.length ? withImages(request.prompt, request.images) : request.prompt, timeoutMs: request.timeoutMs ?? 120_000 });
      fs.rmSync(workDir, { recursive: true, force: true });
      const command = showCommand(config.claudeBin, args, { [schema]: '<รูปคำตอบ>', [request.system]: '<คำสั่งระบบ>' });
      let result: any;
      try { result = JSON.parse(request.images?.length ? run.out.trim().split('\n').findLast((l) => /"type":\s*"result"/.test(l)) ?? '' : run.out); } catch { throw new Error(`Claude ไม่ตอบ: ${run.timedOut ? 'หมดเวลา' : run.err.slice(-200)}`); }
      if (result.is_error || !result.structured_output) throw new Error(`Claude ตอบไม่ได้: ${String(result.result ?? result.subtype).slice(0, 200)}`);
      const usage = result.usage ?? {};
      const tokensIn = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
      const model = Object.keys(result.modelUsage ?? {})[0] ?? request.model;
      return { answer: result.structured_output, tokensIn, tokensOut: usage.output_tokens ?? 0, ms: run.ms, mode: 'claude-local', brand: 'claude', model, effort: request.effort, note: 'บัญชี Claude ในเครื่อง', command, ...(request.images?.length && sawAll(run.out, request.images.length) ? { saw: true as const } : {}) };
    },
  };
}
