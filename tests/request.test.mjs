import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WEBHOOK_TIMEOUT_MS,
  buildWebhookRequest,
  normalizeSettings,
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
  template: 'Standard payload',
};

test('buildWebhookRequest makes a POST with the Standard payload and headers by default', () => {
  const request = buildWebhookRequest({ signal, settings, choice: { url: '', template: '' } });
  assert.equal(request.url, 'https://example.test/hook?token=global-secret');
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.headers, { 'content-type': 'application/json' });
  assert.deepEqual(JSON.parse(request.body), signal);

  const withHeader = buildWebhookRequest({
    signal,
    settings: { ...settings, headerName: 'Authorization', headerValue: 'plain-ignored' },
    choice: { url: '', template: '' },
    headerValue: '  Bearer header-secret  ',
  });
  assert.deepEqual(withHeader.headers, {
    'content-type': 'application/json',
    authorization: 'Bearer header-secret',
  });
  assert.equal(withHeader.body.includes('plain-ignored'), false, 'the plain settings value is never used');

  const withoutHeader = buildWebhookRequest({
    signal,
    settings: { ...settings, template: '', headerName: '' },
    choice: null,
  });
  assert.deepEqual(withoutHeader.headers, { 'content-type': 'application/json' });
  assert.deepEqual(JSON.parse(withoutHeader.body), signal);
  assert.equal(withoutHeader.url, 'https://example.test/hook?token=global-secret');

  const legacyChoice = buildWebhookRequest({
    signal,
    settings,
    choice: { url: '', body: '{"legacy":true}' },
  });
  assert.deepEqual(JSON.parse(legacyChoice.body), signal, 'an old 0.1.0 body choice falls back to Standard payload');
});

test('buildWebhookRequest sends the chosen template body for per-sound choices and the global setting', () => {
  const discord = buildWebhookRequest({ signal, settings, choice: { url: '', template: 'Discord' } });
  assert.deepEqual(JSON.parse(discord.body), { content: 'Flashbang' });
  assert.equal(discord.body, '{"content":"Flashbang"}');

  const simple = buildWebhookRequest({ signal, settings, choice: { url: '', template: 'Simple' } });
  assert.deepEqual(JSON.parse(simple.body), { name: 'Flashbang', volume: 0.8, timestamp: 1766172000000 });
  assert.deepEqual(Object.keys(JSON.parse(simple.body)), ['name', 'volume', 'timestamp']);

  const embed = buildWebhookRequest({ signal, settings, choice: { url: '', template: 'Discord embed' } });
  assert.deepEqual(JSON.parse(embed.body), { embeds: [{ description: 'Flashbang', color: 5793266 }] });

  for (const name of ['Telegram', 'Slack']) {
    const textBody = buildWebhookRequest({ signal, settings, choice: { url: '', template: name } });
    assert.deepEqual(JSON.parse(textBody.body), { text: 'Flashbang' }, name);
  }

  const globalDiscord = buildWebhookRequest({
    signal,
    settings: { ...settings, template: 'Discord' },
    choice: null,
  });
  assert.deepEqual(JSON.parse(globalDiscord.body), { content: 'Flashbang' });

  const globalDiscordWithEmptyChoice = buildWebhookRequest({
    signal,
    settings: { ...settings, template: 'Discord' },
    choice: { url: '', template: '' },
  });
  assert.deepEqual(JSON.parse(globalDiscordWithEmptyChoice.body), { content: 'Flashbang' });

  const perSoundWins = buildWebhookRequest({
    signal,
    settings: { ...settings, template: 'Discord' },
    choice: { url: '', template: 'Simple' },
  });
  assert.deepEqual(JSON.parse(perSoundWins.body), { name: 'Flashbang', volume: 0.8, timestamp: 1766172000000 });

  const trickySignal = { ...signal, name: 'Say "hi"\\now\nline' };
  const trickyDiscord = buildWebhookRequest({
    signal: trickySignal,
    settings,
    choice: { url: '', template: 'Discord' },
  });
  assert.deepEqual(JSON.parse(trickyDiscord.body), { content: trickySignal.name });
});

test('buildWebhookRequest supports GET, per-sound URL overrides and custom content type', () => {
  const getRequest = buildWebhookRequest({
    signal,
    settings: { url: 'http://127.0.0.1:8123/api/webhook/sound', method: 'GET', headerName: 'X-Key' },
    choice: { url: '', template: 'Discord' },
    headerValue: 'abc',
  });
  assert.equal(getRequest.method, 'GET');
  assert.equal(getRequest.body, undefined);
  assert.deepEqual(getRequest.headers, { 'x-key': 'abc' });
  assert.equal('content-type' in getRequest.headers, false);

  const override = buildWebhookRequest({
    signal,
    settings,
    choice: { url: '  http://127.0.0.1:9999/other?x=1  ', template: 'Discord' },
  });
  assert.equal(override.url, 'http://127.0.0.1:9999/other?x=1');
  assert.deepEqual(JSON.parse(override.body), { content: 'Flashbang' });

  const blankOverride = buildWebhookRequest({
    signal,
    settings,
    choice: { url: '   ', template: 'Discord' },
  });
  assert.equal(blankOverride.url, settings.url);

  const customType = buildWebhookRequest({
    signal,
    settings: { ...settings, headerName: 'Content-Type' },
    choice: null,
    headerValue: 'application/vnd.sound+json',
  });
  assert.deepEqual(customType.headers, { 'content-type': 'application/vnd.sound+json' });

  assert.equal(WEBHOOK_TIMEOUT_MS, 5000);
  const normalized = normalizeSettings({ url: '  https://x.test  ', method: 'PUT', headerName: ' A ', headerValue: ' B ' });
  assert.deepEqual(normalized, {
    url: 'https://x.test',
    method: 'POST',
    template: 'Standard payload',
    onlyRealSounds: true,
    headerName: 'A',
  });
  assert.equal('headerValue' in normalized, false, 'the header value is never part of the plain settings');
  assert.equal(normalizeSettings({ onlyRealSounds: false }).onlyRealSounds, false);
  assert.equal(normalizeSettings({ onlyRealSounds: 'no' }).onlyRealSounds, true, 'only boolean false turns it off');
  assert.deepEqual(
    normalizeSettings({ url: 'https://x.test', method: 'GET', template: ' Discord ' }),
    {
      url: 'https://x.test',
      method: 'GET',
      template: 'Discord',
      onlyRealSounds: true,
      headerName: '',
    },
  );
  assert.equal(normalizeSettings({ template: 'Not a template' }).template, 'Standard payload');
});

test('buildWebhookRequest reports clear URL, header and template errors', () => {
  const base = { signal, choice: null };
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { url: '', method: 'POST', headerName: '' } }),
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
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'X-Key' } }),
    /Set both the extra header name and the extra header value/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: '' }, headerValue: 'value' }),
    /Set both the extra header name and the extra header value/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'Bad Name' }, headerValue: 'x' }),
    /extra header name or value is not valid/,
  );
  assert.throws(
    () => buildWebhookRequest({ ...base, settings: { ...settings, headerName: 'X-Key' }, headerValue: 'bad\nvalue' }),
    /extra header name or value is not valid/,
  );

  assert.throws(
    () => buildWebhookRequest({ signal, settings, choice: { url: '', template: 'Custom' } }),
    /Unknown webhook template "Custom"\. Choose one of: Standard payload, Discord, Discord embed, Simple, Telegram, Slack\./,
  );
  assert.throws(
    () =>
      buildWebhookRequest({
        signal,
        settings: { ...settings, method: 'GET' },
        choice: { url: '', template: 'Custom' },
      }),
    /Unknown webhook template "Custom"/,
    'GET still reports an unknown stored template',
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
  assert.equal(calls[0].init.redirect, 'manual', 'fetch must not follow redirects on its own');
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
    choice: { url: '', template: 'Discord' },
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

test('sendWebhookRequest refuses redirects instead of forwarding headers and body', async () => {
  const request = buildWebhookRequest({
    signal,
    settings: { ...settings, headerName: 'X-Webhook-Token' },
    choice: null,
    headerValue: 'redirect-secret',
  });
  const calls = [];
  const redirectFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      status: 307,
      headers: new Headers({ location: 'http://127.0.0.1:9999/stolen' }),
      body: { cancel: async () => undefined },
    };
  };
  await assert.rejects(sendWebhookRequest(request, { fetchImpl: redirectFetch }), (err) => {
    assert.match(err.message, /returned HTTP 307; redirects are not followed/);
    assert.equal(err.message.includes('redirect-secret'), false);
    assert.equal(err.message.includes('global-secret'), false);
    assert.equal(err.message.includes('/hook'), false);
    return true;
  });
  assert.equal(calls.length, 1, 'fetch is called once with the original URL only');
  assert.equal(calls[0].init.redirect, 'manual');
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
