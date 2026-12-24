// Decides what the scanner may talk to. Plain JS because the worker threads load it without a build step.
import dns from 'dns/promises';
import { BlockList } from 'net';

const privateRanges = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
]) privateRanges.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]
]) privateRanges.addSubnet(net, prefix, 'ipv6');

/**
 * True when `hostname` is the scan target itself or one of its subdomains.
 * @param {string} hostname
 * @param {string} target
 */
export function isInScope(hostname, target) {
  const root = target.replace(/^www\./, '');
  return hostname === root || hostname.endsWith(`.${root}`);
}

/**
 * DNS lookup that refuses private and reserved addresses on a public deployment (SSRF guard).
 * Passed to axios as `lookup`, so it also covers redirects and DNS rebinding.
 * @param {string} hostname
 */
export async function guardedLookup(hostname) {
  const addresses = await dns.lookup(hostname.replace(/^\[|\]$/g, ''), { all: true });
  const guarded = process.env.NODE_ENV === 'production' && process.env.ALLOW_PRIVATE_TARGETS !== 'true';
  if (guarded && addresses.some(a => privateRanges.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) {
    throw new Error(`${hostname} resolves to a private or reserved address`);
  }
  return [addresses]; // axios spreads this into its lookup callback
}

/**
 * Axios options shared by the crawler and the workers.
 * @param {string} target hostname that requests and redirects must stay on
 */
export function requestOptions(target) {
  return {
    timeout: 10000,
    maxContentLength: 5 * 1024 * 1024,
    headers: { 'User-Agent': 'WIKI-Security-Scanner/1.0' },
    lookup: guardedLookup,
    beforeRedirect: (/** @type {Record<string, any>} */ { hostname }) => {
      if (!isInScope(hostname, target)) throw new Error(`redirect to out-of-scope host ${hostname}`);
    }
  };
}
