// The setup a person copies into their client. The form follows the makers' documentation (Claude Code: .mcp.json, type http, headers
// with ${VAR}; Codex: config.toml, url, bearer_token_env_var). Address and token can never work: .invalid resolves nowhere (RFC 2606).
import { w } from '../words.js';

export const VAR = 'DOTLINE_TEST_TOKEN';
export const SERVER = 'dotline-test-sample';
export const addressOf = (run) => `https://dotline.invalid/mcp/test/${run.id}`;
export const tokenText = (t) => `SAMPLE-NOT-A-TOKEN-${t.n}`;
export const masked = () => '••••••••••••••••';

export function configOf(run, client = run.client) {
  if (client === 'codex') return `# sample: this address does not exist\n[mcp_servers.${SERVER}]\nurl = "${addressOf(run)}"\nbearer_token_env_var = "${VAR}"\n`;
  return `${JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: addressOf(run), headers: { Authorization: `Bearer \${${VAR}}` } } } }, null, 2)}\n`;
}
export const envLine = (t) => `export ${VAR}="${tokenText(t)}"`;

// what the client is asked to do, in words a person can paste
export function instructionsOf(run) {
  const { pin } = run;
  const rows = pin.asks.filter((a) => a.by === 'client').map((a) => `- ${a.stepName}: ${a.text ?? w('xt.ask.result')} (${a.id})`);
  return [
    w('xt.ins.sample'), '',
    w('xt.ins.head', { run: run.id, name: pin.name, rev: pin.revision }),
    w('xt.ins.case', { id: pin.case.id, name: pin.case.name }),
    w('xt.ins.input', { input: pin.case.input }),
    w('xt.ins.expected', { expected: pin.case.expected }),
    ...(pin.files.files.length ? [w('xt.ins.files', { files: pin.files.files.map((f) => f.name).join(', ') })] : []), '',
    ...[1, 2, 3, 4].map((n) => `${n}. ${w(`xt.ins.${n}`, { server: SERVER, rev: pin.revision })}`), '',
    w('xt.ins.evidence'), ...rows, '', w('xt.ins.never'),
  ].join('\n');
}
