// The quality loop on jobs a person's own AI did (MCP): what it cost is unknown and never 0, an AI that lets its own answer through is no check, a version is not blamed for another AI, and what is
// tested, compared and drafted afterwards is always done and judged by the AI of the company.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, LEAVE, sendAndSetLive, startTestApp, type Client } from './helpers.ts';
import { mcpClient, plainBrain, type Step } from './fakes/mcpClient.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, admin: Client, staff: Client, mine: Client, id = '', ai: ReturnType<typeof mcpClient>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const TOLD = 'Answer from the notes in one sentence.', SAYS = 'ให้ AI ตอบจากโน้ตหนึ่งประโยค', WAS = 'ตอบจากโน้ต ประโยคเดียว';
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  [maker, admin, staff] = [await app.login('builder2'), await app.login('admin'), await app.login('staff')];
  id = ok(await maker.post('/api/projects', { name: 'ถามเรื่องวันลา', about: 'x', from: 'draft' })).id; mine = maker.in(id);
  // orders the Architect put into English, with their Thai beside them, and a check that an AI reads
  const flow = structuredClone(LEAVE['draft/flow.json']) as any; flow.steps[0] = { ...flow.steps[0], does: TOLD, thai: { says: SAYS, was: WAS, of: TOLD } };
  flow.steps.splice(1, 0, { id: 's5', name: 'AI อ่านตรวจ', who: 'code', does: '', agent: null, skills: [], tools: [], notes: [], kind: 'check', check: [{ rule: 'ai-reads', text: 'The answer names no other company.' }], onFail: { do: 'person' } });
  await layFiles(maker, id, { ...LEAVE, 'draft/flow.json': flow });
  ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {})); ok(await sendAndSetLive(mine, admin, 'v1'));
  ok(await admin.post(`/api/admin/access/${id}`, { dept: 'cs', doors: 'both' }));
  ai = mcpClient(app.url, ok(await staff.post('/api/my/mcp-keys', { label: 'Claude ของฉัน' })).key); await ai.start();
});
after(async () => { ai?.close(); await app.stop(); });
const decide = async (job: string, body: object) => ok(await staff.in(id).post(`/api/jobs/${job}/decision`, { draftHash: ok(await staff.in(id).get(`/api/jobs/${job}/draft`)).draftHash, ...body }));
async function own(seen: Step[] = []) { const { job } = await ai.call('job_start', { app: id, schema_version: 1, inputs: { question: 'ลาพักร้อนได้กี่วัน' } }), { now } = await ai.steps(job, plainBrain, seen); assert.equal(now.state, 'waits_for_a_person', JSON.stringify(now)); return job as string; }

test('its AI reads the English orders of the Architect and never the Thai beside them, nor a word about cases or an exam', async () => {
  const seen: Step[] = [], job = await own(seen), all = JSON.stringify(seen);
  assert.equal(seen.length, 2, 'it answers, and it is asked to read its own answer'); assert.match(all, /Answer from the notes in one sentence/); for (const w of [SAYS, WAS, 'C-1', 'holdout']) assert.ok(!all.includes(w), w);
  await decide(job, { decision: 'return', why: 'facts', reason: 'บอกจำนวนวันผิด' });
});
