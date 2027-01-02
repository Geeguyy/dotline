// Codex (OpenAI) through the ChatGPT account on this Mac: "codex exec" with every tool switched off.
// The account folder (CODEX_HOME) comes from local/config.json (codexHome); the app never opens the files in it, only the
// CLI does. --ephemeral keeps no session files; --ignore-user-config and --ignore-rules leave this Mac's settings out.
// The system text goes in through a model catalog in which the chosen model has no tools (Codex has no system-prompt flag).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config.ts';
import { sha16 } from '../util.ts';
import type { SignIn } from './connection.ts';
import { takeRealCall } from './realCalls.ts';
import { cleanEnv, runCli, showCommand } from './cli.ts';
import type { Provider } from './types.ts';

const FILE_STORE = 'cli_auth_credentials_store="file"';
/** features that give Codex a way to run, read, browse or spawn: all off */
const OFF = ['shell_tool', 'unified_exec', 'code_mode_host', 'multi_agent', 'multi_agent_v2', 'view_image', 'collaboration_modes', 'sleep_tool', 'skill_search', 'apps', 'plugins', 'image_generation', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'tool_suggest', 'goals', 'hooks', 'shell_snapshot'];
const LOGIN_TRUST_MS = 5 * 60_000;

export type CodexModel = { slug: string; display_name?: string; visibility?: string; supported_in_api?: boolean; default_reasoning_level?: string; supported_reasoning_levels?: ({ effort: string } | string)[] } & Record<string, unknown>;

/** signIn: the sign-in the program made itself in a folder of the app (connection.ts), when no folder is set by hand */
export function codexAccount(config: Config, signIn: () => SignIn | null = () => null) {
  const home = config.codexHome;
  const work = path.join(config.localDir, 'codex-work');
  const env = () => { const own = signIn(); if (own) { fs.mkdirSync(own.env().HOME, { recursive: true, mode: 0o700 }); return own.env(); } fs.mkdirSync(path.join(work, 'home'), { recursive: true, mode: 0o700 }); return cleanEnv({ HOME: path.join(work, 'home'), CODEX_HOME: home as string }); };
  let loginOkAt = 0;
  let models: CodexModel[] | null = null, modelsOf: string | undefined;

  async function status(): Promise<{ ok: true } | { ok: false; reason: string }> {
    const own = signIn();
    if (own) return own.status();
    if (!home) return { ok: false, reason: 'ยังไม่ได้ตั้งที่อยู่บัญชี Codex ใน local/config.json (codexHome)' };
    if (!fs.existsSync(home)) return { ok: false, reason: 'ไม่พบโฟลเดอร์บัญชี Codex ตามที่ local/config.json บอก' };
    if (Date.now() - loginOkAt < LOGIN_TRUST_MS) return { ok: true };
    const run = await runCli(config.codexBin, ['login', 'status', '-c', FILE_STORE], { env: env(), timeoutMs: 15_000 });
    if (run.code === 0 && /logged in/i.test(`${run.out}${run.err}`)) { loginOkAt = Date.now(); return { ok: true }; }
    return { ok: false, reason: 'บัญชี Codex ยังไม่ได้เข้าสู่ระบบหรือหมดอายุ ต้องให้เจ้าของบัญชี login ใหม่' };
  }

  /** the models this Codex offers, as the CLI itself lists them (kept until the app restarts) */
  async function listModels(): Promise<CodexModel[]> {
    const whose = signIn()?.key; // another sign-in may be offered other models
    if (models && modelsOf === whose) return models;
    const run = await runCli(config.codexBin, ['debug', 'models', '-c', FILE_STORE], { env: env(), timeoutMs: 30_000 });
    if (run.code !== 0) throw new Error(`codex debug models ไม่ได้: ${run.err.trim().split('\n').pop() ?? ''}`);
    const parsed = JSON.parse(run.out);
    models = (parsed.models ?? parsed) as CodexModel[]; modelsOf = whose;
    return models;
  }

  /** a catalog with only the chosen model, its tools taken away and the system text as its instructions */
  async function toolless(model: string, system: string, sees = false): Promise<string> {
    const file = path.join(work, `catalog-${sees ? sha16(model, system, 'image') : sha16(model, system)}.json`);
    if (fs.existsSync(file)) return file;
    const found = (await listModels()).find((m) => m.slug === model);
    if (!found) throw new Error(`Codex ไม่มี model ${model}`);
    const safe: Record<string, unknown> = { ...found, tool_mode: 'direct', experimental_supported_tools: [], apply_patch_tool_type: null, input_modalities: sees ? ['text', 'image'] : ['text'], include_skills_usage_instructions: false, include_plugin_usage_instructions: false, include_apps_usage_instructions: false, base_instructions: system, model_messages: null };
    delete safe.multi_agent_version;
    delete safe.multi_agent_reasoning_effort;
    fs.mkdirSync(work, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify({ models: [safe] }));
    return file;
  }

  const provider: Provider = {
    id: 'codex-local',
    status,
    async ask(request) {
      // a model that says it reads text alone gets no picture
      const own = request.images?.length ? (await listModels()).find((m) => m.slug === request.model) as { input_modalities?: string[] } | undefined : undefined, images = own && (own.input_modalities ?? ['image']).includes('image') ? request.images! : [];
      const catalog = await toolless(request.model, request.system, images.length > 0);
      if (signIn()) takeRealCall(config, 'codex'); // counted before it goes out, as every call of a sign-in of the app's own
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotline-codex-'));
      const schemaFile = path.join(tmp, 'schema.json');
      const last = path.join(tmp, 'last.json');
      fs.writeFileSync(schemaFile, JSON.stringify(request.schema));
      // the program tells the AI where a picture lies: a copy, so that nothing of this computer's folders goes along
      const pictures = images.map((x, i) => { const to = path.join(tmp, `picture-${i + 1}.${x.type.split('/')[1]}`); fs.copyFileSync(x.path, to); return to; });
      const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '--ignore-user-config', '--ignore-rules', '-c', FILE_STORE,
        '-c', `model="${request.model}"`, '-c', `model_catalog_json="${catalog}"`, '-c', `model_reasoning_effort=${request.effort}`,
        '-c', 'include_permissions_instructions=false', '-c', 'include_environment_context=false', '-c', 'web_search="disabled"',
        ...OFF.flatMap((f) => ['--disable', f]), ...pictures.map((x) => `--image=${x}`), '--output-schema', schemaFile, '-o', last, '-'];
      const run = await runCli(config.codexBin, args, { env: images.length ? { ...env(), RUST_LOG: 'codex_core::image_preparation=warn' } : env(), cwd: tmp, input: request.prompt, timeoutMs: request.timeoutMs ?? 180_000 });
      const command = showCommand(config.codexBin, args, { [`model_catalog_json="${catalog}"`]: 'model_catalog_json=<model ไม่มีเครื่องมือ + คำสั่งระบบ>', [schemaFile]: '<รูปคำตอบ>', [last]: '<ไฟล์คำตอบ>' });
      let answer: Record<string, unknown> | null = null;
      try { answer = JSON.parse(fs.readFileSync(last, 'utf8')); } catch { /* no answer: told below */ }
      fs.rmSync(tmp, { recursive: true, force: true });
      const events = run.out.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const tools = events.filter((e) => e.type?.startsWith('item.') && e.item?.type && !['reasoning', 'agent_message', 'error'].includes(e.item.type));
      if (tools.length) throw new Error(`Codex พยายามใช้เครื่องมือ (${tools[0].item.type}) ซึ่งปิดไว้ คำตอบนี้ถูกทิ้ง`);
      if (!answer) {
        const said = events.map((e) => (e.type === 'error' ? e.message : e.type === 'turn.failed' ? e.error?.message : '')).filter(Boolean).join(' ');
        throw new Error(`Codex ไม่ตอบ: ${run.timedOut ? 'หมดเวลา' : (said || run.err.trim().split('\n').pop() || 'ไม่บอกเหตุผล').slice(0, 200)}`);
      }
      const usage = events.findLast((e) => e.type === 'turn.completed')?.usage ?? {};
      return { answer, tokensIn: usage.input_tokens ?? 0, tokensOut: usage.output_tokens ?? 0, ms: run.ms, mode: 'codex-local', brand: 'codex', model: request.model, effort: request.effort, note: 'บัญชี Codex (ChatGPT) ในเครื่อง', ...(images.length && !/failed to prepare message image/.test(run.err) ? { saw: true as const } : {}), command };
    },
  };
  return { provider, listModels, status };
}
