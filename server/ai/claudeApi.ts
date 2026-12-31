// Claude through the Anthropic API, paid per use. The key comes from the environment only (ANTHROPIC_API_KEY), never a web page.
// Not yet called for real: tested against a pretend server. Request shape from the official docs, checked 22 Dec 2026:
// https://platform.claude.com/docs/en/build-with-claude/structured-outputs (output_config.format)
// https://platform.claude.com/docs/en/build-with-claude/effort (output_config.effort)
import type { Config } from '../config.ts';
import { companyKey } from '../companyAi.ts';
import type { Provider } from './types.ts';

export const ANTHROPIC_VERSION = '2026-10-21';
const MAX_OUTPUT_TOKENS = 16000;

export function claudeApiProvider(config: Config): Provider {
  // the key a company gave for its own work comes first (companyAi.ts); the one of the machine is for whoever started the app with it
  const key = (): string | undefined => companyKey(config) ?? process.env.ANTHROPIC_API_KEY;
  return {
    id: 'claude-api',
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    async status() {
      return key() ? { ok: true } : { ok: false, reason: 'ยังไม่ได้ตั้ง ANTHROPIC_API_KEY ใน env ของเครื่องที่เปิดแอป' };
    },
    async ask(request) {
      const body = {
        model: request.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: request.system,
        messages: [{ role: 'user', content: request.prompt }],
        output_config: { effort: request.effort, format: { type: 'json_schema', schema: request.schema } },
      };
      const started = Date.now();
      const response = await fetch(`${config.claudeApiBase}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': key() as string, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(request.timeoutMs ?? 120_000),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`Claude API ตอบ ${response.status}: ${data?.error?.message ?? ''}`.slice(0, 200));
      // the JSON is in the text block, and only to be trusted when the answer ended normally
      if (data.stop_reason !== 'end_turn') throw new Error(`Claude API หยุดก่อนตอบครบ (${data.stop_reason})`);
      const text = data.content?.find((c: any) => c.type === 'text')?.text;
      let answer: Record<string, unknown>;
      try { answer = JSON.parse(text); } catch { throw new Error('Claude API ไม่ได้ตอบในรูปที่ขอ'); }
      const u = data.usage ?? {};
      const command = `POST /v1/messages · anthropic-version ${ANTHROPIC_VERSION} · model ${body.model} · output_config.effort ${request.effort} · output_config.format json_schema · max_tokens ${body.max_tokens}`;
      return { answer, tokensIn: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), tokensOut: u.output_tokens ?? 0, ms: Date.now() - started, mode: 'claude-api', brand: 'claude', model: data.model ?? request.model, effort: request.effort, note: 'Claude API (จ่ายตามใช้)', command };
    },
  };
}
