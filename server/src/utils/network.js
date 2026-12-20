// Keeps requests to customer-supplied URLs (page import, AI base URLs, AI actions) away from
// internal addresses, so nobody can use this server to reach its own network (SSRF).
import dns from 'node:dns';
import net from 'node:net';
import { badRequest } from './httpError.js';

const PRIVATE_RANGES = {
  ipv4: ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/3'],
  // ::/96, 64:ff9b::/96 and 2002::/16 are IPv6 forms that can carry a private IPv4 address inside them.
  ipv6: ['::/96', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8', '64:ff9b::/96', '2002::/16'],
};

// BlockList also recognises IPv4 addresses written as IPv6, such as ::ffff:7f00:1 (= 127.0.0.1).
const privateAddresses = new net.BlockList();
for (const [family, ranges] of Object.entries(PRIVATE_RANGES)) {
  for (const range of ranges) {
    const [address, prefix] = range.split('/');
    privateAddresses.addSubnet(address, Number(prefix), family);
  }
}

export function isPrivateAddress(ip) {
  const family = net.isIP(ip);
  return !family || privateAddresses.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

const bareHost = (hostname) => hostname.replace(/^\[|\]$/g, '').toLowerCase();
const isInternalName = (host) => host === 'localhost' || /\.(localhost|local|internal)$/.test(host);

/** Throws unless the host is a public internet address. */
export async function assertPublicHost(hostname) {
  const host = bareHost(hostname);
  if (isInternalName(host)) throw badRequest('Local and internal addresses are not allowed.');
  let addresses;
  if (net.isIP(host)) addresses = [{ address: host }];
  else {
    try {
      addresses = await dns.promises.lookup(host, { all: true });
    } catch {
      throw badRequest(`Could not find the website "${host}".`);
    }
  }
  if (addresses.some(({ address }) => isPrivateAddress(address))) {
    throw badRequest('That URL points to a private network address, which is not allowed.');
  }
}

/**
 * Drop-in `lookup` for http(s).request that refuses private addresses. It checks the very address
 * the socket connects to, so a DNS record that changes after assertPublicHost() can't slip through.
 */
export function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return callback(err);
    const found = Array.isArray(address) ? address : [{ address }];
    if (found.some((entry) => isPrivateAddress(entry.address))) {
      return callback(Object.assign(new Error('Private network address'), { code: 'EPRIVATE' }));
    }
    return callback(null, address, family);
  });
}
