// Request building and sending for the Sidetone webhook extension. This file
// has no Sidetone imports, so the request rules can be tested on their own.
// Carry the host's cache-busting tag to the template module, so an extension
// update in a running app never mixes new request code with old templates.
const cacheTag = new URL(import.meta.url).searchParams.get('sidetone');
const moduleQuery = cacheTag ? `?sidetone=${encodeURIComponent(cacheTag)}` : '';
const { buildTemplatePayload, normalizeTemplateName, templateNameFor } = await import(
  `./templates.mjs${moduleQuery}`
);

export const WEBHOOK_TIMEOUT_MS = 5000;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

/** Keep the global settings in the shape the request builder expects. */
export function normalizeSettings(raw) {
  const value = isRecord(raw) ? raw : {};
  return {
    url: text(value.url).trim(),
    method: value.method === 'GET' ? 'GET' : 'POST',
    template: normalizeTemplateName(value.template),
    onlyRealSounds: value.onlyRealSounds !== false,
    headerName: text(value.headerName).trim(),
  };
}

/**
 * Reduce a URL to its origin before logging or reporting it. Path, query,
 * fragment and login details stay out of logs and errors, because webhook
 * tokens for services like Discord and Home Assistant live in the path.
 * The full URL is still used for the request.
 */
export function sanitizeUrl(raw) {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '(invalid URL)';
    return url.origin;
  } catch {
    return '(invalid URL)';
  }
}

function resolveUrl(settings, choice) {
  const override = isRecord(choice) ? text(choice.url).trim() : '';
  const raw = override || settings.url;
  if (!raw) {
    throw new Error('Webhook URL is missing. Set the URL in the extension settings or for this sound.');
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Webhook URL is not a valid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Webhook URL must start with http:// or https://.');
  }
  return url.href;
}

function headerObject(settings, method, rawHeaderValue) {
  const headers = new Headers();
  if (method === 'POST') headers.set('Content-Type', 'application/json');
  const name = settings.headerName;
  const value = text(rawHeaderValue).trim();
  if (!name && !value) return headers;
  if (!name || !value) {
    throw new Error('Set both the extra header name and the extra header value, or leave both empty.');
  }
  try {
    headers.set(name, value);
  } catch {
    throw new Error('The extra header name or value is not valid.');
  }
  return headers;
}

/** Build the JSON body for a template. GET also calls this to catch an unknown stored template. */
function templateBody(templateName, signal) {
  const payload = buildTemplatePayload(templateName, signal);
  let body;
  try {
    body = JSON.stringify(payload);
  } catch {
    throw new Error(`The webhook template "${templateName}" could not be written as JSON.`);
  }
  if (typeof body !== 'string') {
    throw new Error(`The webhook template "${templateName}" did not produce a JSON body.`);
  }
  return body;
}

/**
 * Build one HTTP request for a sound.play signal. The body comes from the
 * per-sound template; Test signals and old choices without a template use the
 * global template setting. GET sends no body.
 */
export function buildWebhookRequest({
  signal,
  settings: rawSettings,
  choice = null,
  headerValue = '',
} = {}) {
  const settings = normalizeSettings(rawSettings);
  const method = settings.method;
  const url = resolveUrl(settings, choice);
  const headers = headerObject(settings, method, headerValue);
  const templateName = templateNameFor(settings, choice);
  let body;
  if (method === 'POST') {
    body = templateBody(templateName, signal);
  } else {
    // GET sends no body, but an unknown stored template is still reported.
    templateBody(templateName, signal);
  }
  const headerCopy = {};
  headers.forEach((value, key) => {
    headerCopy[key] = value;
  });
  return { url, method, headers: headerCopy, body };
}

function timeoutError(safeUrl, timeoutMs) {
  return new Error(`Webhook request to ${safeUrl} timed out after ${timeoutMs} ms.`);
}

/**
 * Send one request. There are no retries. Error messages and logs use the URL
 * without query, fragment or login details, and never include header values or
 * the body.
 */
export async function sendWebhookRequest(request, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : WEBHOOK_TIMEOUT_MS;
  const log = options.log ?? (() => undefined);
  const safeUrl = sanitizeUrl(request.url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const init = {
      method: request.method,
      headers: request.headers,
      signal: controller.signal,
      // Never let fetch follow a redirect: a 307/308 would forward the extra
      // header (often a secret) and body to another origin or to plain HTTP.
      redirect: 'manual',
    };
    if (request.body !== undefined) init.body = request.body;
    let response;
    try {
      response = await fetchImpl(request.url, init);
    } catch (err) {
      if (controller.signal.aborted) throw timeoutError(safeUrl, timeoutMs);
      const code = err?.cause?.code ?? err?.code;
      const suffix = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
      throw new Error(`Webhook request to ${safeUrl} failed${suffix}.`);
    }
    if (controller.signal.aborted) throw timeoutError(safeUrl, timeoutMs);
    if (response && typeof response.body?.cancel === 'function') {
      try {
        await response.body.cancel();
      } catch {
        /* the status is already known */
      }
    }
    const status = response && typeof response.status === 'number' ? response.status : 0;
    if (status >= 300 && status < 400) {
      throw new Error(`Webhook request to ${safeUrl} returned HTTP ${status}; redirects are not followed.`);
    }
    if (status < 200 || status >= 300) {
      throw new Error(`Webhook request to ${safeUrl} returned HTTP ${status}.`);
    }
    log(`[sidetone-webhook] ${request.method} ${safeUrl} -> ${status}`);
    return { status };
  } finally {
    clearTimeout(timer);
  }
}
