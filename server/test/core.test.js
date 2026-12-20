import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers.js';

const { chunkText, cleanText } = await import('../src/services/rag/chunker.js');
const { parseEncryptionKey, parseProxyHops, redactUri } = await import('../src/utils/config.js');
const { normalize, dot } = await import('../src/services/rag/vector.js');
const { uniqueSources } = await import('../src/services/rag/retriever.js');
const { encryptSecret, decryptSecret, maskSecret } = await import('../src/utils/crypto.js');
const { buildSystemPrompt, toChatMessages } = await import('../src/services/chat/agent.js');
const { htmlToText } = await import('../src/services/rag/extract.js');

describe('chunker', () => {
  it('returns nothing for empty input and one chunk for short text', () => {
    assert.deepEqual(chunkText('   '), []);
    assert.deepEqual(chunkText('Hello world. This is short.'), ['Hello world. This is short.']);
  });

  it('splits long text into bounded, overlapping chunks without losing words', () => {
    const sentences = Array.from({ length: 120 }, (_, i) => `Sentence number ${i} talks about topic ${i % 7}.`);
    const text = [sentences.slice(0, 60).join(' '), sentences.slice(60).join(' ')].join('\n\n');
    const chunks = chunkText(text, { chunkSize: 400, overlap: 80 });
    assert.ok(chunks.length > 5);
    for (const c of chunks) assert.ok(c.length <= 400 + 80, `chunk too long: ${c.length}`);
    for (let i = 0; i < 120; i += 1) assert.ok(chunks.some((c) => c.includes(`number ${i} `)), `missing sentence ${i}`);
    // neighbours share some text (overlap)
    const tailWords = chunks[0].split(' ').slice(-3).join(' ');
    assert.ok(chunks[1].includes(tailWords));
  });

  it('normalises whitespace', () => {
    assert.equal(cleanText('a\r\n\r\n\r\n\r\nb \t c'), 'a\n\nb c');
  });
});

describe('vectors', () => {
  it('normalised dot product equals cosine similarity', () => {
    const a = normalize([3, 4]);
    assert.ok(Math.abs(dot(a, a) - 1) < 1e-9);
    assert.ok(Math.abs(dot(a, normalize([4, -3]))) < 1e-9);
  });
});

describe('citations', () => {
  const hit = (sourceId, score) => ({ sourceId, title: sourceId, url: null, score });

  it('lists each source once and leaves out clearly weaker matches', () => {
    const cited = uniqueSources([hit('gift', 0.73), hit('gift', 0.7), hit('shipping', 0.58), hit('products', 0.58)]);
    assert.deepEqual(cited.map((s) => s.sourceId), ['gift']);
  });

  it('keeps sources that match about equally well, up to the limit', () => {
    const cited = uniqueSources([hit('a', 0.6), hit('b', 0.58), hit('c', 0.56), hit('d', 0.55)]);
    assert.deepEqual(cited.map((s) => s.sourceId), ['a', 'b', 'c']);
    assert.deepEqual(uniqueSources([]), []);
  });
});

describe('secret encryption', () => {
  it('round-trips and detects tampering', () => {
    const enc = encryptSecret('AIzaSy-secret-key');
    assert.notEqual(enc, 'AIzaSy-secret-key');
    assert.equal(decryptSecret(enc), 'AIzaSy-secret-key');
    const parts = enc.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    assert.throws(() => decryptSecret(parts.join(':')));
  });

  it('masks keys for display', () => {
    assert.equal(maskSecret('AIzaSyABCDEFGH1234'), 'AIza••••1234');
    assert.equal(maskSecret('short'), '••••••');
  });
});

describe('configuration', () => {
  it('accepts a 32-byte encryption key as hex or base64, and nothing else', () => {
    const hex = 'ab'.repeat(32);
    assert.equal(parseEncryptionKey(hex), hex);
    assert.equal(parseEncryptionKey(Buffer.from(hex, 'hex').toString('base64')), hex);
    assert.throws(() => parseEncryptionKey('too-short'), /32 bytes/);
    assert.throws(() => parseEncryptionKey(Buffer.alloc(16).toString('base64')), /32 bytes/);
  });

  it('accepts only a sensible number of proxies', () => {
    assert.equal(parseProxyHops('3'), 3);
    assert.equal(parseProxyHops('0'), 0);
    for (const bad of ['true', '-1', '1.5', '99']) assert.throws(() => parseProxyHops(bad), /TRUST_PROXY_HOPS/);
  });

  it('never shows database credentials in logs', () => {
    assert.equal(redactUri('mongodb+srv://me:p@ss@cluster.example.net/sahayak'), 'mongodb+srv://***@cluster.example.net/sahayak');
    assert.equal(redactUri('mongodb://127.0.0.1:27017/sahayak'), 'mongodb://127.0.0.1:27017/sahayak');
  });
});

describe('agent prompt', () => {
  const bot = { name: 'Helper', tone: 'friendly', handoffEnabled: true, instructions: 'Mention our 24/7 hotline only if asked.' };

  it('includes rules, business instructions and numbered knowledge', () => {
    const prompt = buildSystemPrompt({
      bot,
      orgName: 'Acme',
      contexts: [{ title: 'Refunds', url: 'https://acme.test/refunds', text: 'Refunds within 30 days.' }],
    });
    assert.match(prompt, /You are Helper, the AI customer-support assistant for Acme/);
    assert.match(prompt, /handoff_to_human/);
    assert.match(prompt, /Mention our 24\/7 hotline/);
    assert.match(prompt, /\[1\] Refunds \(https:\/\/acme\.test\/refunds\)\nRefunds within 30 days\./);
  });

  it('tells the model not to turn missing information into a "no", and to keep the script', () => {
    const prompt = buildSystemPrompt({ bot, orgName: 'Acme', contexts: [] });
    assert.match(prompt, /Missing information is not a "no"/);
    assert.match(prompt, /same script/);
  });

  it('omits handoff instructions when handoff is disabled', () => {
    const prompt = buildSystemPrompt({ bot: { ...bot, handoffEnabled: false }, orgName: 'Acme', contexts: [] });
    assert.doesNotMatch(prompt, /handoff_to_human/);
    assert.match(prompt, /No relevant information/);
  });

  it('converts history: drops system/error messages and leading assistant turns', () => {
    const turns = toChatMessages([
      { role: 'ai', content: 'Welcome!' },
      { role: 'visitor', content: 'hi' },
      { role: 'system', content: 'Agent joined' },
      { role: 'agent', content: 'Hello from a human' },
      { role: 'ai', content: 'oops', isError: true },
      { role: 'visitor', content: 'thanks' },
    ]);
    assert.deepEqual(turns, [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello from a human' },
      { role: 'user', content: 'thanks' },
    ]);
  });
});

describe('html extraction', () => {
  it('keeps main content and structure, drops scripts and navigation', () => {
    const { title, text } = htmlToText(
      '<html><head><title>FAQ</title><script>evil()</script></head><body><nav>Menu</nav><main><h1>Shipping</h1><p>We ship in 3 days.</p><ul><li>India</li><li>USA</li></ul></main><footer>©</footer></body></html>',
    );
    assert.equal(title, 'FAQ');
    const clean = cleanText(text);
    assert.match(clean, /Shipping\n+We ship in 3 days\./);
    assert.match(clean, /• India/);
    assert.doesNotMatch(clean, /evil|Menu|©/);
  });
});
