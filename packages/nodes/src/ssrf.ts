import dns from 'node:dns';
import net from 'node:net';

export class SsrfError extends Error {}

export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (net.isIPv6(ip)) {
    const h = new URL(`http://[${ip}]/`).hostname; // canonical compressed form, e.g. [::ffff:a00:1]
    return /^\[(::1?|fc|fd|fe[89ab]|ff|::ffff:|64:ff9b:|2001:db8:)/.test(h) || h === '[::]' || h === '[::1]';
  }
  return true; // not an address we understand: refuse
}

type Resolver = (host: string) => Promise<{ address: string }[]>;
const systemResolver: Resolver = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

/** Checks scheme, literal addresses and resolved addresses. Returns the parsed URL. */
export async function assertPublicUrl(raw: string, allow: ReadonlySet<string> = new Set(), resolve: Resolver = systemResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SsrfError('The URL is not valid.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new SsrfError(`Blocked: only http and https URLs are allowed (got ${url.protocol}).`);
  if (allow.has(url.host)) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) throw new SsrfError('Blocked: the URL points at this machine.');
  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new SsrfError('Blocked: the URL points at a private or reserved address.');
    return url;
  }
  const addrs = await resolve(host);
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new SsrfError('Blocked: the host resolves to a private or reserved address.');
  return url;
}

/**
 * Used as the socket's `lookup`, so the address that is checked is the address that is connected to.
 * This closes the gap where a name resolves to a public address for the check and a private one for the request.
 */
export function guardedLookup(resolve: Resolver = systemResolver) {
  return (hostname: string, options: any, cb: (...a: any[]) => void) => {
    resolve(hostname).then(
      (addrs) => {
        if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) return cb(new SsrfError('Blocked: the host resolves to a private or reserved address.'));
        const withFamily = addrs.map((a) => ({ address: a.address, family: net.isIPv6(a.address) ? 6 : 4 }));
        return options?.all ? cb(null, withFamily) : cb(null, withFamily[0].address, withFamily[0].family);
      },
      (err) => cb(err),
    );
  };
}
