// Sidetone webhook extension. A real sound is sent only when the sound has a
// per-sound choice. The Test button sends a test request with the global
// settings and the full test payload.
import {
  WEBHOOK_TIMEOUT_MS,
  buildWebhookRequest,
  normalizeSettings,
  sendWebhookRequest,
} from './lib/request.mjs';

let settings = normalizeSettings({});

export function onEnable(context) {
  settings = normalizeSettings(context && context.settings);
}

export function onDisable() {
  settings = normalizeSettings({});
}

function isTestSignal(signal, rawChoice) {
  return (
    rawChoice === null &&
    signal.soundId === 'test' &&
    signal.name === 'Test' &&
    signal.source === 'ui' &&
    signal.volume === 0.8 &&
    Array.isArray(signal.tags) &&
    signal.tags.length === 0
  );
}

export async function onSignal(signal, context = {}) {
  if (!signal || signal.type !== 'sound.play') return false;
  const rawChoice = context && typeof context === 'object' ? context.choice ?? null : null;
  const choice =
    rawChoice && typeof rawChoice === 'object' && !Array.isArray(rawChoice) ? rawChoice : null;
  if (!isTestSignal(signal, rawChoice) && !choice) return false;
  const request = buildWebhookRequest({ signal, settings, choice });
  await sendWebhookRequest(request, {
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    log: (line) => console.log(line),
  });
  return true;
}

export default { onEnable, onDisable, onSignal };
