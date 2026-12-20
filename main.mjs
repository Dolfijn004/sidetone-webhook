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
let headerValue = '';
let log = (line) => console.log(line);

function text(value) {
  return typeof value === 'string' ? value : '';
}

async function readHeaderValue(context) {
  const raw = context && typeof context === 'object' ? context : {};
  if (raw.secrets && typeof raw.secrets.get === 'function') {
    try {
      const value = await raw.secrets.get('header.value');
      return typeof value === 'string' ? value.trim() : '';
    } catch {
      return '';
    }
  }
  // Fallback for a host without context.secrets (0.2.x). Current hosts keep
  // the value in the encrypted secret store, never in the plain settings.
  const legacy = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  return text(legacy.headerValue).trim();
}

export async function onEnable(context = {}) {
  settings = normalizeSettings(context && context.settings);
  headerValue = await readHeaderValue(context);
  log = context && typeof context.log === 'function' ? (line) => context.log(line) : (line) => console.log(line);
}

export function onDisable() {
  settings = normalizeSettings({});
  headerValue = '';
  log = (line) => console.log(line);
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
  const test = isTestSignal(signal, rawChoice, testFlag);
  if (!test && !choice) return false;
  // Editor previews and the headphone preview button are skipped by default.
  // The Test button always goes through, even if its source looks like preview.
  if (!test && settings.onlyRealSounds && signal.source === 'preview') return false;
  const request = buildWebhookRequest({ signal, settings, choice, headerValue });
  const result = await sendWebhookRequest(request, {
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    log,
  });
  return { result: `sent, ${result.status}` };
}

export default { onEnable, onDisable, onSignal };
