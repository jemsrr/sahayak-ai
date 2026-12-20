// Keeps chat working when the chosen model is overloaded: the same request goes to a lighter
// model from the same provider (same API key) instead of making the visitor wait or fail.
import { AIError } from './http.js';

const COOLDOWN_MS = 2 * 60_000;
const coolingDown = new Map(); // key -> time until which the main model is skipped

const isOverloaded = (err) => err instanceof AIError && ['unavailable', 'rate_limited', 'timeout'].includes(err.code);

/**
 * @param {{ key: string, model: string, backupModel?: string, startWithinMs: number,
 *           run: (model: string, params: object) => Promise<object> }} options
 *   run() performs one chat request. Nothing is repeated once text has reached the visitor.
 * @returns the chat result plus `model`, the model that actually answered.
 */
export async function chatWithBackup({ key, model, backupModel, startWithinMs, run }, params) {
  const answerWith = async (name, extra) => ({ ...(await run(name, { ...params, ...extra })), model: name });
  if (!backupModel || backupModel === model) return answerWith(model);
  if ((coolingDown.get(key) || 0) > Date.now()) return answerWith(backupModel);

  let started = false;
  let tooSlow = false;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    tooSlow = true;
    controller.abort();
  }, startWithinMs);

  try {
    const result = await answerWith(model, {
      signal: controller.signal,
      onText: (delta) => {
        started = true;
        clearTimeout(timer);
        params.onText?.(delta);
      },
    });
    coolingDown.delete(key);
    return result;
  } catch (err) {
    if (started || !(tooSlow || isOverloaded(err))) throw err;
    console.warn(`[ai] ${model} ${tooSlow ? `did not start within ${startWithinMs / 1000}s` : `failed (${err.code})`}; using ${backupModel}`);
    coolingDown.set(key, Date.now() + COOLDOWN_MS);
  } finally {
    clearTimeout(timer);
  }
  return answerWith(backupModel);
}
