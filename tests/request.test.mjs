import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WEBHOOK_TIMEOUT_MS,
  buildWebhookRequest,
  normalizeSettings,
  renderBodyTemplate,
  sanitizeUrl,
  sendWebhookRequest,
} from '../lib/request.mjs';

const signal = {
  type: 'sound.play',
  soundId: 'abc123',
  name: 'Flashbang',
  tags: ['meme', 'loud'],
  volume: 0.8,
  source: 'deck',
  timestamp: 1766172000000,
};

const settings = {
  url: 'https://example.test/hook?token=global-secret',
  method: 'POST',
  headerName: 'Authorization',
  headerValue: 'Bearer header-secret',
};

test('buildWebhookRequest makes a POST with the full payload and headers by default', () => {
  const request = buildWebhookRequest({ signal, settings, choice: { url: '', body: '' } });
  assert.equal(request.url, 'https://example.test/hook?token=global-secret');
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.headers, {
    'content-type': 'application/json',
    authorization: 'Bearer header-secret',
  });
  assert.deepEqual(JSON.parse(request.body), signal);

  const withoutHeader = buildWebhookRequest({
    signal,
    settings: { ...settings, headerName: '', headerValue: '' },
    choice: null,
  });
  assert.deepEqual(withoutHeader.headers, { 'content-type': 'application/json' });
  assert.deepEqual(JSON.parse(withoutHeader.body), signal);
  assert.equal(withoutHeader.url, 'https://example.test/hook?token=global-secret');
});

test('buildWebhookRequest supports GET, per-sound URL overrides and custom content type', () => {
  const getRequest = buildWebhookRequest({
    signal,
    settings: { url: 'http://127.0.0.1:8123/api/webhook/sound', method: 'GET', headerName: 'X-Key', headerValue: 'abc' },
    choice: { url: '', body: '' },
  });
  assert.equal(getRequest.method, 'GET');
  assert.equal(getRequest.body, undefined);
  assert.deepEqual(getRequest.headers, { 'x-key': 'abc' });
  assert.equal('content-type' in getRequest.headers, false);

  const override = buildWebhookRequest({
    signal,
    settings,
    choice: { url: '  http://127.0.0.1:9999/other?x=1  ', body: '' },
  });
  assert.equal(override.url, 'http://127.0.0.1:9999/other?x=1');

  const blankOverride = buildWebhookRequest({
    signal,
    settings,
    choice: { url: '   ', body: '' },
  });
  assert.equal(blankOverride.url, settings.url);

  const customType = buildWebhookRequest({
    signal,
    settings: { ...settings, headerName: 'Content-Type', headerValue: 'application/vnd.sound+json' },
    choice: null,
  });
  assert.deepEqual(customType.headers, { 'content-type': 'application/vnd.sound+json' });

  assert.equal(WEBHOOK_TIMEOUT_MS, 5000);
  assert.deepEqual(normalizeSettings({ url: '  https://x.test  ', method: 'PUT', headerName: ' A ', headerValue: ' B ' }), {
    url: 'https://x.test',
    method: 'POST',
    headerName: 'A',
    headerValue: 'B',
  });
});

test('buildWebhookRequest reports clear URL and header errors', () => {
  const base = { signal, choice: null };
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { url: '', method: 'POST', headerName: '', headerValue: '' } }),
    /Webhook URL is missing/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, url: 'not a url' } }),
    /Webhook URL is not a valid URL/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, url: 'ftp://example.test/hook' } }),
    /Webhook URL must start with http:\/\/ or https:\/\//,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'X-Key', headerValue: '' } }),
    /Set both the extra header name and the extra header value/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: '', headerValue: 'value' } }),
    /Set both the extra header name and the extra header value/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'Bad Name', headerValue: 'x' } }),
    /extra header name or value is not valid/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'X-Key', headerValue: 'bad\nvalue' } }),
    /extra header name or value is not valid/,
  );
});

test('body templates replace the payload and escape values in and out of JSON strings', () => {
  const trickySignal = {
    ...signal,
    name: 'Say "hi"\\now\nline',
    tags: ['a"b', 'c'],
  };
  const choice = {
    url: '',
    note: 'Line "two"\nend',
    meta: { label: 'Nested' },
    body:
      '{"name":"{{name}}","tags":{{tags}},"volume":{{volume}},"volText":"{{volume}}","timestamp":{{timestamp}},"note":"{{choice.note}}","nested":"{{choice.meta.label}}","raw":{{name}},"tagsText":"{{tags}}"}',
  };
  const request = buildWebhookRequest({ signal: trickySignal, settings, choice });
  const parsed = JSON.parse(request.body);
  assert.equal(parsed.name, trickySignal.name);
  assert.deepEqual(parsed.tags, trickySignal.tags);
  assert.equal(parsed.volume, 0.8);
  assert.equal(parsed.volText, '0.8');
  assert.equal(parsed.timestamp, 1766172000000);
  assert.equal(parsed.note, choice.note);
  assert.equal(parsed.nested, 'Nested');
  assert.equal(parsed.raw, trickySignal.name);
  assert.equal(parsed.tagsText, JSON.stringify(trickySignal.tags));
  assert.equal(request.body.includes('{{'), false, 'no placeholder is left behind');

  const defaultBody = buildWebhookRequest({ signal, settings, choice: { url: '', body: '   ' } });
  assert.deepEqual(JSON.parse(defaultBody.body), signal);

  const getWithTemplate = buildWebhookRequest({
    signal,
    settings: { ...settings, method: 'GET' },
    choice: { url: '', body: '{"name":"{{name}}"}' },
  });
  assert.equal(getWithTemplate.body, undefined);
});

test('invalid templates and unknown placeholders give clear errors', () => {
  const build = (body) => buildWebhookRequest({ signal, settings, choice: { url: '', body } });
  assert.throws(() => build('not json'), /JSON body template is not valid JSON/);
  assert.throws(() => build('{"name": }'), /JSON body template is not valid JSON/);
  assert.throws(() => build('{"name":"{{name}}"'), /JSON body template is not valid JSON/);
  assert.throws(() => build('{"name":"{{missing}}"}'), /unknown placeholder \{\{missing\}\}/);
  assert.throws(() => build('{"name":"{{choice.note}}"}'), /choice has no field "note"/);
  assert.throws(() => build('{"name":"{{name}"}'), /unclosed placeholder/);
  assert.throws(() => build('{"name":"{{}}"}'), /empty placeholder/);
  assert.throws(() => renderBodyTemplate('{"choice":{{choice}}}', signal, null), /has no choice/);
  assert.throws(
    () =>
      buildWebhookRequest({
        signal,
        settings: { ...settings, method: 'GET' },
        choice: { url: '', body: '{invalid' },
      }),
    /JSON body template is not valid JSON/,
    'GET still checks a stored template',
  );
});

test('sanitizeUrl keeps only the origin, so path tokens and query secrets stay hidden', () => {
  assert.equal(
    sanitizeUrl('https://user:pass@example.test:8443/path/to/hook?token=secret&x=1#frag'),
    'https://example.test:8443',
  );
  assert.equal(
    sanitizeUrl('https://discord.com/api/webhooks/123/very-secret-token?wait=true'),
    'https://discord.com',
  );
  assert.equal(
    sanitizeUrl('http://homeassistant.local:8123/api/webhook/secret-id'),
    'http://homeassistant.local:8123',
  );
  assert.equal(sanitizeUrl('not a url'), '(invalid URL)');
  assert.equal(sanitizeUrl(''), '(invalid URL)');
  assert.equal(sanitizeUrl('ftp://example.test/hook'), '(invalid URL)');
});

test('sendWebhookRequest sends once, accepts 2xx and logs only a sanitized URL', async () => {
  const request = buildWebhookRequest({ signal, settings, choice: null });
  const calls = [];
  const logs = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { status: 204, body: { cancel: async () => undefined } };
  };
  const result = await sendWebhookRequest(request, {
    fetchImpl: fakeFetch,
    log: (line) => logs.push(line),
  });
  assert.deepEqual(result, { status: 204 });
  assert.equal(calls.length, 1, 'no retries');
  assert.equal(calls[0].url, request.url);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers, request.headers);
  assert.equal(calls[0].init.body, request.body);
  assert.equal(calls[0].init.signal instanceof AbortSignal, true);
  assert.equal(logs.length, 1);
  assert.equal(logs[0], '[sidetone-webhook] POST https://example.test -> 204');
  assert.equal(logs[0].includes('global-secret'), false);
  assert.equal(logs[0].includes('header-secret'), false);
  assert.equal(logs[0].includes('/hook'), false);
});

test('sendWebhookRequest rejects HTTP errors and network errors once without leaking secrets', async () => {
  const request = buildWebhookRequest({ signal, settings, choice: null });
  let calls = 0;
  const failingFetch = async () => {
    calls += 1;
    return { status: 500 };
  };
  await assert.rejects(
    sendWebhookRequest(request, { fetchImpl: failingFetch, log: () => assert.fail('no success log') }),
    (err) => {
      assert.match(err.message, /returned HTTP 500/);
      assert.equal(err.message.includes('global-secret'), false);
      assert.equal(err.message.includes('header-secret'), false);
      return true;
    },
  );
  assert.equal(calls, 1, 'a failed request is not retried');

  calls = 0;
  const discordRequest = buildWebhookRequest({
    signal,
    settings: { ...settings, url: 'https://discord.com/api/webhooks/123/very-secret-token?wait=true' },
    choice: null,
  });
  await assert.rejects(
    sendWebhookRequest(discordRequest, {
      fetchImpl: async () => {
        calls += 1;
        return { status: 429 };
      },
    }),
    (err) => {
      assert.equal(err.message, 'Webhook request to https://discord.com returned HTTP 429.');
      assert.equal(err.message.includes('very-secret-token'), false);
      assert.equal(err.message.includes('/api/webhooks'), false);
      return true;
    },
  );
  assert.equal(calls, 1, 'an HTTP error with a token in the path is not retried');

  calls = 0;
  const networkFetch = async () => {
    calls += 1;
    const error = new Error('connect ECONNREFUSED https://example.test/hook?token=global-secret');
    error.cause = { code: 'ECONNREFUSED' };
    throw error;
  };
  await assert.rejects(sendWebhookRequest(request, { fetchImpl: networkFetch }), (err) => {
    assert.match(err.message, /failed \(ECONNREFUSED\)/);
    assert.equal(err.message.includes('global-secret'), false);
    assert.equal(err.message.includes('hook?'), false);
    return true;
  });
  assert.equal(calls, 1, 'a network error is not retried');
});

test('sendWebhookRequest stops after the timeout with a clear sanitized error', async () => {
  const request = buildWebhookRequest({ signal, settings, choice: null });
  let calls = 0;
  const hangingFetch = async (_url, init) => {
    calls += 1;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener(
        'abort',
        () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        { once: true },
      );
    });
  };
  await assert.rejects(
    sendWebhookRequest(request, { fetchImpl: hangingFetch, timeoutMs: 25 }),
    (err) => {
      assert.match(err.message, /timed out after 25 ms/);
      assert.equal(err.message.includes('global-secret'), false);
      assert.equal(err.message.includes('header-secret'), false);
      return true;
    },
  );
  assert.equal(calls, 1, 'a timed out request is not retried');
});
