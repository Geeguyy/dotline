// Reading one address of a company system, and nothing else: GET only, 5 seconds, 256 KB, and never a machine inside the network, unless the owner of the app has allowed that host.
// The name is looked up once and the answer is what is connected to, so a name cannot be one machine when it is checked and another when it is asked.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export const MOST_MS = 5000, MOST_ANSWER = 256 * 1024, MOST_HOPS = 3;
export type Code = 'ok' | 'not-found' | 'timeout' | 'auth' | 'private' | 'redirect' | 'too-big' | 'unreachable' | 'status' | 'unreadable';
export class CallFailed extends Error { code: Code; constructor(code: Code, words: string) { super(words); this.code = code; } }

const CLOSED = new net.BlockList();
for (const [at, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as [string, number][]) CLOSED.addSubnet(at, bits, 'ipv4');
for (const [at, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as [string, number][]) CLOSED.addSubnet(at, bits, 'ipv6');
/** this machine, or one that only the network around it can reach. An IPv4 address written as an IPv6 one is the IPv4 one */
export function isInside(ip: string): boolean {
  const four = /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1], hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (four) return isInside(four);
  if (hex) { const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)]; return isInside(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
  const family = net.isIP(ip);
  return family === 0 || CLOSED.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}
const INSIDE = 'ระบบนี้อยู่ในเครื่องนี้หรือในเครือข่ายภายใน เจ้าของแอปต้องอนุญาตก่อน';
const bare = (host: string): string => host.replace(/^\[(.*)\]$/, '$1');

type Ask = { url: URL; headers: Record<string, string>; allowed: boolean; signal: AbortSignal };
function one({ url, headers, allowed, signal }: Ask): Promise<{ status: number; location: string | null; text: string }> {
  return new Promise((resolve, reject) => {
    const host = bare(url.hostname);
    if (net.isIP(host) && isInside(host) && !allowed) return reject(new CallFailed('private', INSIDE));
    const lookup: net.LookupFunction = (name, options, done) => dns.lookup(name, { ...options, all: true }, (error, found) => {
      const list = (found ?? []) as unknown as dns.LookupAddress[];
      if (error || !list.length) return done(error ?? new Error('no address'), '', 4);
      if (!allowed && list.some((a) => isInside(a.address))) return done(new CallFailed('private', INSIDE) as NodeJS.ErrnoException, '', 4);
      if ((options as dns.LookupAllOptions).all) (done as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list); else done(null, list[0].address, list[0].family);
    });
    const request = (url.protocol === 'https:' ? https : http).request(url, { method: 'GET', headers, lookup, signal, agent: false }, (res) => {
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (c: Buffer) => { size += c.length; if (size > MOST_ANSWER) { res.destroy(); reject(new CallFailed('too-big', 'ระบบตอบกลับมาใหญ่เกิน 256 KB')); return; } chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? null, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    request.on('error', reject);
    request.end();
  });
}
/** the text of the answer. A way to another host is not followed: the key would go with it */
export async function getText(asked: { url: URL; headers: Record<string, string>; allowed: boolean; ms?: number }): Promise<string> {
  const signal = AbortSignal.timeout(asked.ms ?? MOST_MS); let url = asked.url;
  try {
    for (let hop = 0; ; hop++) {
      const { status, location, text } = await one({ ...asked, url, signal });
      if (status >= 300 && status < 400 && location) {
        const to = new URL(location, url);
        if (to.origin !== asked.url.origin || hop >= MOST_HOPS) throw new CallFailed('redirect', 'ระบบส่งต่อไปที่อื่น แอปไม่ตามไป');
        url = to; continue;
      }
      if (status === 404) throw new CallFailed('not-found', 'ระบบไม่มีข้อมูลนี้');
      if (status === 401 || status === 403) throw new CallFailed('auth', 'ระบบไม่รับรหัสที่ตั้งไว้');
      if (status < 200 || status >= 300) throw new CallFailed('status', `ระบบตอบว่าทำไม่ได้ (${status})`);
      return text;
    }
  } catch (error) {
    if (error instanceof CallFailed) throw error;
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof CallFailed) throw cause;
    if (signal.aborted) throw new CallFailed('timeout', `ระบบไม่ตอบใน ${Math.round((asked.ms ?? MOST_MS) / 1000)} วินาที`);
    throw new CallFailed('unreachable', 'ติดต่อระบบไม่ได้');
  }
}
