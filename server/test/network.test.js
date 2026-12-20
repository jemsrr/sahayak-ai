// Requests to customer-supplied URLs must never reach internal addresses (SSRF).
import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import './helpers.js';

process.env.ALLOW_PRIVATE_AI_URLS = 'false'; // the production default

const { assertPublicHost, isPrivateAddress, publicLookup } = await import('../src/utils/network.js');
const { runAction } = await import('../src/services/actions/index.js');

describe('private address check', () => {
  it('recognises internal addresses in every notation', () => {
    const internal = [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
      '::', '::1', 'fc00::1', 'fd12::1', 'fe80::1', 'fe90::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::7f00:1',
      'not-an-ip',
    ];
    for (const ip of internal) assert.equal(isPrivateAddress(ip), true, ip);
    for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivateAddress(ip), false, ip);
  });

  it('rejects internal hosts, including IPv4 addresses written as IPv6', async () => {
    for (const url of ['http://localhost/', 'http://db.internal/', 'http://2130706433/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/']) {
      await assert.rejects(assertPublicHost(new URL(url).hostname), /not allowed/, url);
    }
    await assertPublicHost('8.8.8.8');
  });

  it('refuses to connect when a name resolves to an internal address', async () => {
    for (const options of [{ all: true }, {}]) {
      const err = await new Promise((resolve) => publicLookup('localhost', options, resolve));
      assert.equal(err?.code, 'EPRIVATE');
    }
  });

  it('keeps AI actions away from internal addresses', async () => {
    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits += 1;
      res.end('{}');
    });
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    for (const host of ['127.0.0.1', 'localhost', '[::ffff:127.0.0.1]']) {
      const outcome = await runAction({ method: 'POST', url: `http://${host}:${port}/`, headers: [], responseFields: [] }, {});
      assert.deepEqual([outcome.state, outcome.error], ['failed', 'The address is on a private network.'], host);
    }
    assert.equal(hits, 0);
    server.close();
  });
});
