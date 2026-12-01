import dns from 'node:dns';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { Agent, setGlobalDispatcher } from 'undici';

/**
 * Outbound-request guards. This server fetches URLs that users (and Canvas responses) supply,
 * so every outbound host is checked to stop it being used to reach private networks (SSRF).
 */

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(addr, prefix, 'ipv4');
for (const [addr, prefix] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96],
  ['2001:db8::', 32],
] as const) blocked.addSubnet(addr, prefix, 'ipv6');
// Note: no ::ffff:0:0/96 rule. Node's BlockList matches every IPv4 address against it.
// IPv4-mapped IPv6 addresses are unwrapped by mappedIPv4() below instead.

/** Returns the embedded IPv4 address of an IPv4-mapped IPv6 address (::ffff:a.b.c.d or ::ffff:7f00:1), else null. */
function mappedIPv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const dotted = lower.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  let head = lower;
  let tail: number[] = [];
  if (dotted) {
    head = dotted[1].endsWith('::') ? dotted[1] : dotted[1].slice(0, -1);
    tail = dotted[2].split('.').map(Number);
    tail = [(tail[0] << 8) | tail[1], (tail[2] << 8) | tail[3]];
  }
  const [left, right = ''] = head.split('::');
  const parts = (p: string) => (p ? p.split(':').filter(Boolean).map(h => parseInt(h, 16)) : []);
  const l = parts(left);
  const r = [...parts(right), ...tail];
  const words = head.includes('::') ? [...l, ...Array(8 - l.length - r.length).fill(0), ...r] : [...l, ...r];
  if (words.length !== 8 || words.slice(0, 5).some(w => w !== 0) || words[5] !== 0xffff) return null;
  return [words[6] >> 8, words[6] & 255, words[7] >> 8, words[7] & 255].join('.');
}

export function isPrivateAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 0) return true;
  if (family === 4) return blocked.check(ip, 'ipv4');
  // IPv4-mapped IPv6: judge the embedded IPv4 address
  const v4 = mappedIPv4(ip);
  if (v4) return blocked.check(v4, 'ipv4');
  return blocked.check(ip, 'ipv6');
}

/**
 * Every outbound connection made by fetch() goes through this DNS lookup (see installOutboundGuard),
 * so the IP is checked at connect time. That closes DNS rebinding: a host that looked public at
 * sign-in but later resolves to a private address is refused on every request, not just the first.
 */
type LookupCallback = (err: Error | null, address?: string | { address: string; family: number }[], family?: number) => void;

export function guardedLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = addresses as { address: string; family: number }[];
    const loopbackOk = localTestingAllowed() && (hostname === 'localhost' || hostname === '127.0.0.1');
    if (!list.length || (!loopbackOk && list.some(a => isPrivateAddress(a.address)))) {
      return callback(Object.assign(new Error(`Blocked connection to non-public address for ${hostname}`), { code: 'EBLOCKED' }));
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

let guardInstalled = false;
export function installOutboundGuard(): void {
  if (guardInstalled) return;
  setGlobalDispatcher(new Agent({ connect: { lookup: guardedLookup as never }, headersTimeout: 20_000, bodyTimeout: 20_000 }));
  guardInstalled = true;
}

/** Local-only escape hatch for tests against a mock Canvas. Refused on Vercel. */
function localTestingAllowed(): boolean {
  return process.env.UNSAFE_ALLOW_LOCAL_CANVAS === '1' && !process.env.VERCEL;
}

/** Throws unless `raw` is an https URL whose host resolves only to public addresses. */
export async function assertPublicHttpsUrl(raw: string | URL): Promise<URL> {
  const url = new URL(raw);
  if (localTestingAllowed() && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return url;
  if (url.protocol !== 'https:') throw new Error('Only https:// addresses are allowed');
  if (url.username || url.password) throw new Error('Addresses with credentials are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new Error('Use your Canvas web address, not an IP address');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('That address is not a public Canvas site');
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not find ${host}. Check the Canvas address`);
  }
  if (addresses.length === 0 || addresses.some(a => isPrivateAddress(a.address))) {
    throw new Error('That address is not a public Canvas site');
  }
  return url;
}

function hostAllowlist(): string[] {
  return (process.env.CANVAS_HOST_ALLOWLIST ?? '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

/**
 * Turns what a person typed ("canvas.myschool.edu", "https://canvas.myschool.edu/courses/1")
 * into a checked Canvas origin ("https://canvas.myschool.edu").
 */
export async function normalizeCanvasUrl(input: string): Promise<string> {
  let text = String(input ?? '').trim();
  if (!text) throw new Error('Enter your Canvas web address');
  if (text.length > 255) throw new Error('That address is too long');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error('That does not look like a web address');
  }
  const allow = hostAllowlist();
  if (allow.length) {
    const host = url.hostname.toLowerCase();
    const ok = allow.some(rule => (rule.startsWith('*.') ? host.endsWith(rule.slice(1)) : host === rule));
    if (!ok) throw new Error('This connector is not set up for that Canvas site');
  }
  await assertPublicHttpsUrl(url);
  return url.origin;
}
