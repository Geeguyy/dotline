// What the made-up client does, worked out at once when the preview control is pressed and then read by the clock (session.js), so
// a reload lands in the same place. Each row is one message between client and Touchstone, with what it changes. No call is made.
import { clients, mcpTools, PROTOCOL } from './fixtures.js';
import { sampleHash, wantsClip } from './pins.js';

export const scenariosFor = (pin, all) => all.filter((s) => (s !== 'noClip' || wantsClip(pin)) && (s !== 'noCapability' || !!cannotOf(pin)));
// the capability this preview lets the client lack: the one that makes the clip, or else the last one asked for
export const cannotOf = (pin) => { const caps = pin.capabilities ?? []; return caps.find((c) => pin.asks.some((a) => a.step === c.step && a.kind === 'clip')) ?? caps.at(-1) ?? null; };

// rows: { at, ms, dir: 'client' (client to Touchstone) | 'server', method, name?, request, response, ok, does?: { … } }
// context: what the client opened of the pinned sources, call by call, already answered (runs/manifest.js)
export function makeScript({ runId, pin, client, scenario, context = [] }) {
  const c = clients[client];
  const rows = [];
  let t = 700, id = 0;
  const say = (method, params, result, { name, ok = true, ms = 40, http, does, gap = 260 } = {}) => {
    id += 1;
    rows.push({ at: t, ms, dir: 'client', method, ...(name ? { name } : {}), ok, request: { jsonrpc: '2.0', id, method, params }, response: http ? { http, ...result } : { jsonrpc: '2.0', id, result }, ...(does ? { does } : {}) });
    t += gap;
  };
  const call = (name, args, result, o = {}) => say('tools/call', { name, arguments: { run_id: runId, ...args } }, { structuredContent: result, isError: o.ok === false }, { name, ...o });
  const fail = (code) => ({ fail: code });

  const init = { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: c.info };
  if (scenario === 'wrongToken') {
    say('initialize', init, { error: 'invalid_token' }, { ok: false, http: 401, ms: 12, does: fail('token') });
    return rows;
  }
  say('initialize', init, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'dotline-test-sample', version: 'sample' } }, { ms: 31, gap: 500, does: { connect: { client: c.name, protocol: PROTOCOL } } });
  const found = scenario === 'noTools' ? mcpTools.slice(0, 2) : mcpTools;
  say('tools/list', {}, { tools: found.map((x) => ({ name: x.name })) }, { ms: 18, gap: 600, ok: scenario !== 'noTools', does: { tools: found.map((x) => x.name), ...(scenario === 'noTools' ? fail('tools') : {}) } });
  if (scenario === 'noTools') return rows;
  call('get_test', {}, { revision: pin.revision, case: pin.case.id, files: pin.files.files.map((f) => f.name), steps: pin.graph.nodes.length }, { ms: 24, gap: 500 });

  // the client is asked first what it can do; what it lacks blocks that step by the step's own rule
  const caps = pin.capabilities ?? [], cannot = scenario === 'noCapability' ? cannotOf(pin) : null;
  if (caps.length) { const said = caps.map((c) => ({ step: c.step, name: c.name, onMissing: c.onMissing, ok: c.step !== cannot?.step })); call('report_capabilities', { capabilities: said.map(({ step, name, ok }) => ({ step, capability: name, available: ok })) }, { noted: said.length }, { ms: 21, gap: 400, does: { caps: said } }); }
  const done = new Set(); // what came so far: a dotline check reads only that
  const asks = pin.asks.filter((a) => a.by !== 'person' && a.kind !== 'source');
  const opened = new Set();
  const open = (step) => {
    if (opened.has(step)) return;
    opened.add(step);
    for (const { call: c2, ok, result, event } of context.filter((x) => x.call.step === step)) {
      const { tool, ...args } = c2, base = String(c2.ref ?? '').replace(/@.*/, ''), owes = pin.asks.find((a) => a.kind === 'source' && a.step === step && (a.source === c2.ref || a.source.startsWith(`${base}@`)));
      const does = { context: event, ...(tool === 'read_context' && owes ? (ok ? { got: [{ id: owes.id, ref: c2.ref, hash: event.hash }] } : { refused: [{ id: owes.id, why: event.why === 'notPinned' ? 'notPinned' : 'revoked' }] }) : {}) };
      call(tool, args, tool === 'read_context' && ok ? { ...result, text: `${result.text.slice(0, 160)}${result.text.length > 160 ? ' …' : ''}` } : result, { ok, ms: 12, gap: 120, does });
    }
  };
  const half = Math.max(1, Math.floor(asks.length / 2));
  let sent = 0;
  const ran = new Set(), read = new Set(); // steps dotline did, steps the client read
  for (const a of asks) {
    if (scenario !== 'oldRevision') open(a.step);
    if (cannot && a.step === cannot.step) { if (cannot.onMissing === 'stop') break; continue; }
    if (scenario === 'expires' && sent >= half) { call('submit_evidence', { step: a.step, evidence: a.id }, { error: 'expired_token' }, { ok: false, ms: 9, does: { expire: true } }); return rows; }
    if (scenario === 'stops' && sent >= half) { rows.push({ at: t + 1600, ms: 0, dir: 'server', method: 'ping', ok: false, request: { jsonrpc: '2.0', id: 's1', method: 'ping' }, response: null, does: fail('silent') }); return rows; }
    const ref = `run/${runId}/${a.step}/${a.id}`;
    const hash = sampleHash([runId, pin.revision, a.id]);
    if (a.kind === 'check') { // dotline's own check: nothing handed in, nothing to read
      const before = asks.slice(0, asks.indexOf(a)), need = a.reads ?? [];
      const lacks = before.some((x) => need.includes(x.kind) && !done.has(x.id));
      call('run_step', { step: a.step, check: a.id }, lacks ? { ran: false, reason: 'nothing_to_read' } : { ran: true, evidence: [a.id] }, { ok: !lacks, ms: 60, does: lacks ? { refused: [{ id: a.id, why: 'noGround' }] } : { got: [{ id: a.id, ref: `run/${runId}/${a.step}/${a.id}`, hash: sampleHash([runId, pin.revision, a.id]) }] } });
      sent += 1;
      continue;
    }
    if (a.by === 'touchstone') {
      if (!ran.has(a.step)) { // one call per step, all its pieces at once
        ran.add(a.step);
        const mine = asks.filter((x) => x.step === a.step && x.by === 'touchstone');
        call('run_step', { step: a.step, input_ref: `run/${runId}/before/${a.step}` }, { output_ref: `run/${runId}/${a.step}`, evidence: mine.map((x) => x.id) }, { ms: 180, does: { got: mine.map((x) => ({ id: x.id, ref: `run/${runId}/${x.step}/${x.id}`, hash: sampleHash([runId, pin.revision, x.id]) })) } });
        sent += mine.length;
      }
      continue;
    }
    if (scenario === 'noClip' && a.kind === 'clip') continue;
    if (!read.has(a.step)) { read.add(a.step); call('get_step', { step: a.step }, { references: pin.refs.filter((r) => r.step === a.step).map((r) => r.ref), evidence: pin.asks.filter((x) => x.step === a.step).map((x) => x.id) }, { ms: 15, gap: 200 }); }
    const old = scenario === 'oldRevision';
    const revision = old ? sampleHash(pin.revision).slice(7, 13) : pin.revision;
    // a check of a clip that never came has nothing to stand on
    const noGround = scenario === 'noClip' && a.kind === 'technical' && aboutClip(pin, a);
    const refused = old ? 'revision' : noGround ? 'noClip' : null;
    call('submit_evidence', { revision, step: a.step, evidence: a.id, ref, hash }, refused ? { accepted: false, reason: refused } : { accepted: true }, { ok: !refused, ms: 27, does: refused ? { refused: [{ id: a.id, why: refused }], ...(old ? { ...fail('revision'), sentRevision: revision } : {}) } : { got: [{ id: a.id, ref, hash }] } });
    if (old) return rows;
    if (!refused) done.add(a.id);
    sent += 1;
  }
  const got = new Set(rows.flatMap((r) => r.does?.got ?? []).map((x) => x.id));
  const said = context.find((x) => x.call.tool === 'finish');
  call('finish_test', said ? { says_used: said.call.used } : {}, { received: got.size, missing: pin.asks.filter((a) => !got.has(a.id)).map((a) => a.id) }, { ms: 14, does: { finish: true, ...(said ? { context: said.event } : {}) } });
  return rows;
}

// is this piece a check of the rendered clip? its step gives the clip, or takes it in after a step that gives it
function aboutClip(pin, a) {
  const makers = new Set(pin.asks.filter((x) => x.kind === 'clip').map((x) => x.step));
  return makers.has(a.step) || pin.graph.edges.some((e) => e.to === a.step && makers.has(e.from));
}
