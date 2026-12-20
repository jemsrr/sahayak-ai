import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers.js';

const { chatWithBackup } = await import('../src/services/ai/backup.js');
const { AIError } = await import('../src/services/ai/http.js');

const overloaded = () => new AIError('high demand', { code: 'unavailable', status: 503 });
const setup = (key, main, startWithinMs = 1000) => {
  const used = [];
  const run = async (model, params) => {
    used.push(model);
    if (model === 'main') return main(params);
    params.onText?.('from backup');
    return { text: 'from backup' };
  };
  return { used, options: { key, model: 'main', backupModel: 'lite', startWithinMs, run } };
};

describe('backup chat model', () => {
  it('uses the chosen model when it works', async () => {
    const { used, options } = setup('works', async () => ({ text: 'hi' }));
    assert.deepEqual(await chatWithBackup(options, {}), { text: 'hi', model: 'main' });
    assert.deepEqual(used, ['main']);
  });

  it('switches when the model is overloaded and skips it while it cools down', async () => {
    const { used, options } = setup('overloaded', async () => { throw overloaded(); });
    assert.equal((await chatWithBackup(options, {})).model, 'lite');
    assert.equal((await chatWithBackup(options, {})).model, 'lite');
    assert.deepEqual(used, ['main', 'lite', 'lite']);
  });

  it('switches when the model does not start answering in time', async () => {
    const { options } = setup('slow', ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))), 20);
    assert.equal((await chatWithBackup(options, {})).text, 'from backup');
  });

  it('never repeats an answer the visitor has already started reading', async () => {
    const seen = [];
    const { used, options } = setup('mid-stream', async ({ onText }) => { onText('Refunds take'); throw overloaded(); });
    await assert.rejects(chatWithBackup(options, { onText: (t) => seen.push(t) }), /high demand/);
    assert.deepEqual([used, seen], [['main'], ['Refunds take']]);
  });

  it('keeps setup errors visible, and does nothing without a backup model', async () => {
    const wrongKey = setup('bad-key', async () => { throw new AIError('API key not valid', { code: 'auth' }); });
    await assert.rejects(chatWithBackup(wrongKey.options, {}), /API key not valid/);
    const none = setup('no-backup', async () => { throw overloaded(); });
    await assert.rejects(chatWithBackup({ ...none.options, backupModel: undefined }, {}), /high demand/);
    assert.deepEqual([wrongKey.used, none.used], [['main'], ['main']]);
  });
});
