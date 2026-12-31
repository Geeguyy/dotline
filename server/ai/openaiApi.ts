// OpenAI models through the OpenAI Responses API, paid per use. The key comes from the environment only (OPENAI_API_KEY).
// Not yet called for real: tested against a pretend server. Request shape from the official docs, checked 22 Dec 2026:
// https://developers.openai.com/api/docs/guides/structured-outputs (text.format json_schema)
// https://developers.openai.com/api/docs/guides/reasoning (reasoning.effort, max_output_tokens, usage)
import type { Config } from '../config.ts';
import type { Provider } from './types.ts';

const MAX_OUTPUT_TOKENS = 25000;

export function openaiApiProvider(config: Config): Provider {
  return {
    id: 'openai-api',
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    async status() {
      return process.env.OPENAI_API_KEY ? { ok: true } : { ok: false, reason: 'ยังไม่ได้ตั้ง OPENAI_API_KEY ใน env ของเครื่องที่เปิดแอป' };
    },
    async ask(request) {
      const body = {
        model: request.model,
        input: [{ role: 'system', content: request.system }, { role: 'user', content: request.prompt }],
        reasoning: { effort: request.effort },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        text: { format: { type: 'json_schema', name: 'answer', strict: true, schema: request.schema } },
      };
      const started = Date.now();
      const response = await fetch(`${config.openaiApiBase}/v1/responses`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(request.timeoutMs ?? 180_000),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`OpenAI API ตอบ ${response.status}: ${data?.error?.message ?? ''}`.slice(0, 200));
      if (data.status !== 'completed') throw new Error(`OpenAI API หยุดก่อนตอบครบ (${data.status}${data.incomplete_details?.reason ? `: ${data.incomplete_details.reason}` : ''})`);
      const parts = (data.output ?? []).flatMap((o: any) => o.content ?? []);
      if (parts.some((p: any) => p.type === 'refusal')) throw new Error('OpenAI API ปฏิเสธที่จะตอบ');
      const text = parts.find((p: any) => p.type === 'output_text')?.text;
      let answer: Record<string, unknown>;
      try { answer = JSON.parse(text); } catch { throw new Error('OpenAI API ไม่ได้ตอบในรูปที่ขอ'); }
      const command = `POST /v1/responses · model ${body.model} · reasoning.effort ${request.effort} · text.format json_schema (strict) · max_output_tokens ${body.max_output_tokens}`;
      return { answer, tokensIn: data.usage?.input_tokens ?? 0, tokensOut: data.usage?.output_tokens ?? 0, ms: Date.now() - started, mode: 'openai-api', brand: 'codex', model: data.model ?? request.model, effort: request.effort, note: 'OpenAI API (จ่ายตามใช้)', command };
    },
  };
}
