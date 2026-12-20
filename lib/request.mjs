// Request building and sending for the Sidetone webhook extension. This file
// has no Sidetone imports, so the request rules can be tested on their own.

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
    headerName: text(value.headerName).trim(),
    headerValue: text(value.headerValue).trim(),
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

function headerObject(settings, method) {
  const headers = new Headers();
  if (method === 'POST') headers.set('Content-Type', 'application/json');
  const name = settings.headerName;
  const value = settings.headerValue;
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

function placeholderValue(token, signal, choice) {
  if (!token) throw new Error('The body template has an empty placeholder.');
  if (token === 'choice') {
    if (!isRecord(choice)) {
      throw new Error('The body template uses {{choice}}, but this sound has no choice.');
    }
    return choice;
  }
  if (token.startsWith('choice.')) {
    const path = token.slice('choice.'.length).split('.');
    if (path.some((part) => !part)) {
      throw new Error(`The body template uses an unknown placeholder {{${token}}}.`);
    }
    if (!isRecord(choice)) {
      throw new Error(`The body template uses {{${token}}}, but this sound has no choice.`);
    }
    let current = choice;
    for (const part of path) {
      if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, part)) {
        throw new Error(`The body template uses {{${token}}}, but the choice has no field "${part}".`);
      }
      current = current[part];
    }
    return current;
  }
  if (!isRecord(signal) || !Object.prototype.hasOwnProperty.call(signal, token)) {
    throw new Error(`The body template uses an unknown placeholder {{${token}}}.`);
  }
  return signal[token];
}

function stringContent(value) {
  let rendered;
  if (typeof value === 'string') rendered = value;
  else if (value === null || value === undefined) rendered = '';
  else if (typeof value === 'object') rendered = JSON.stringify(value);
  else rendered = String(value);
  return JSON.stringify(rendered).slice(1, -1);
}

function jsonValue(value) {
  if (value === undefined) return 'null';
  const encoded = JSON.stringify(value);
  if (encoded === undefined) {
    throw new Error('The body template uses a value that cannot be written as JSON.');
  }
  return encoded;
}

/**
 * Fill placeholders in a JSON body template. Inside a JSON string the value is
 * escaped as text. Outside a string the value is written as a JSON value, so
 * `"{{name}}"` and `{{tags}}` both produce valid JSON.
 */
export function renderBodyTemplate(template, signal, choice) {
  let result = '';
  let inString = false;
  let escaping = false;
  for (let index = 0; index < template.length; ) {
    const char = template[index];
    if (inString) {
      if (escaping) {
        result += char;
        escaping = false;
        index += 1;
        continue;
      }
      if (char === '\\') {
        result += char;
        escaping = true;
        index += 1;
        continue;
      }
      if (char === '"') {
        inString = false;
        result += char;
        index += 1;
        continue;
      }
    } else if (char === '"') {
      inString = true;
      result += char;
      index += 1;
      continue;
    }
    if (char === '{' && template[index + 1] === '{') {
      const end = template.indexOf('}}', index + 2);
      if (end < 0) throw new Error('The body template has an unclosed placeholder.');
      const token = template.slice(index + 2, end).trim();
      if (!token) throw new Error('The body template has an empty placeholder.');
      const value = placeholderValue(token, signal, choice);
      result += inString ? stringContent(value) : jsonValue(value);
      index = end + 2;
      continue;
    }
    result += char;
    index += 1;
  }
  return result;
}

function templateBody(template, signal, choice) {
  const rendered = renderBodyTemplate(template, signal, choice);
  let parsed;
  try {
    parsed = JSON.parse(rendered);
  } catch {
    throw new Error('The JSON body template is not valid JSON. Check quotes, commas and brackets.');
  }
  return JSON.stringify(parsed);
}

/**
 * Build one HTTP request for a sound.play signal. A non-empty per-sound body
 * template replaces the default full signal payload for POST. GET sends no
 * body, but still checks a stored template.
 */
export function buildWebhookRequest({ signal, settings: rawSettings, choice = null } = {}) {
  const settings = normalizeSettings(rawSettings);
  const method = settings.method;
  const url = resolveUrl(settings, choice);
  const headers = headerObject(settings, method);
  let body;
  const template = isRecord(choice) ? text(choice.body).trim() : '';
  if (method === 'POST') {
    body = template ? templateBody(template, signal, choice) : JSON.stringify(signal);
  } else if (template) {
    // GET sends no body, but a stored template still has to be valid JSON.
    templateBody(template, signal, choice);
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
    if (status < 200 || status >= 300) {
      throw new Error(`Webhook request to ${safeUrl} returned HTTP ${status}.`);
    }
    log(`[sidetone-webhook] ${request.method} ${safeUrl} -> ${status}`);
    return { status };
  } finally {
    clearTimeout(timer);
  }
}
