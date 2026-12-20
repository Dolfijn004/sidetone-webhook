// Sidetone webhook extension. A real sound is sent only when the sound has a
// per-sound choice. The Test button sends a test request with the global
// settings. The request body comes from the chosen template (see
// lib/templates.mjs); the global template covers Test and old choices without
// a template.
// The host imports this entry with a cache-busting query when an extension
// restarts. Pass that tag on to the helper modules, so an in-place update also
// loads the new request and template files instead of modules cached for the
// previous version.
const cacheTag = new URL(import.meta.url).searchParams.get('sidetone');
const moduleQuery = cacheTag ? `?sidetone=${encodeURIComponent(cacheTag)}` : '';
const { WEBHOOK_TIMEOUT_MS, buildWebhookRequest, normalizeSettings, sendWebhookRequest } = await import(
  `./lib/request.mjs${moduleQuery}`
);

let settings = normalizeSettings({});

export function onEnable(context) {
  settings = normalizeSettings(context && context.settings);
}

export function onDisable() {
  settings = normalizeSettings({});
}

function isTestSignal(signal, rawChoice, testFlag) {
  // The host sets context.test only for the Test button, so a real library
  // sound that happens to look like the fixed test payload stays a normal sound.
  return (
    testFlag === true &&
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
  const testFlag = context && typeof context === 'object' ? context.test === true : false;
  const choice =
    rawChoice && typeof rawChoice === 'object' && !Array.isArray(rawChoice) ? rawChoice : null;
  if (!isTestSignal(signal, rawChoice, testFlag) && !choice) return false;
  const request = buildWebhookRequest({ signal, settings, choice });
  await sendWebhookRequest(request, {
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    log: (line) => console.log(line),
  });
  return true;
}

export default { onEnable, onDisable, onSignal };
