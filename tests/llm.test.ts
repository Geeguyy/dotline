import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig, ROOT } from '../server/config.ts';
import { createLlm, forRecordings, NoRecording } from '../server/llm.ts';

const recorded = path.join(ROOT, 'samples', 'customer-reply', 'recorded');
const base = { system: 's', prompt: 'p', schema: {}, model: 'm', effort: 'low' as const };

test('recorded mode is the default and needs no account', () => {
  const config = loadConfig({ localDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-')) });
  assert.equal(config.llmMode, process.env.DOTLINE_LLM ?? 'recorded');
});

test('recorded mode: exact text, then topic, then a general answer, each labelled', async () => {
  const llm = forRecordings(createLlm(loadConfig({ llmMode: 'recorded' })), recorded);
  const exact = await llm.ask({ ...base, purpose: 'draft', recordKey: 'มีหน้าร้านให้ไปดูของจริงไหมคะ' });
  assert.match(exact.note, /ตรงกับข้อความนี้/);
  const topic = await llm.ask({ ...base, purpose: 'draft', recordKey: 'กล่องมาถึง ของข้างในแตกหมด' });
  assert.match(topic.note, /เลือกตามหัวข้อ/);
  const general = await llm.ask({ ...base, purpose: 'draft', recordKey: 'ร้านรับบัตรเครดิตไหม' });
  assert.match(general.note, /แบบทั่วไป/);
  assert.equal(general.mode, 'recorded');
});

test('recorded mode never makes up a check result for a reply it has not seen', async () => {
  const llm = forRecordings(createLlm(loadConfig({ llmMode: 'recorded' })), recorded);
  await assert.rejects(llm.ask({ ...base, purpose: 'judge', recordKey: 'ข้อความที่ไม่เคยเห็น' }), NoRecording);
});

test('the real ways refuse clearly when they are not set up', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const api = forRecordings(createLlm(loadConfig({ llmMode: 'api' })), recorded);
  await assert.rejects(api.ask({ ...base, purpose: 'draft', recordKey: 'x' }), /ANTHROPIC_API_KEY/);
  if (saved) process.env.ANTHROPIC_API_KEY = saved;
  const local = forRecordings(createLlm(loadConfig({ llmMode: 'claude-local', claudeTokenFile: null })), recorded);
  await assert.rejects(local.ask({ ...base, purpose: 'draft', recordKey: 'x' }), /claudeTokenFile/);
});
