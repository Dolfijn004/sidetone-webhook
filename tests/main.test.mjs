import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { onDisable, onEnable, onSignal } from '../main.mjs';
import {
  DEFAULT_TEMPLATE_NAME,
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
  TEMPLATE_NAMES,
} from '../lib/templates.mjs';

const realSignal = {
  type: 'sound.play',
  soundId: 'abc123',
  name: 'Flashbang',
  tags: ['meme'],
  volume: 0.8,
  source: 'deck',
  timestamp: 1766172000000,
};

const testSignal = {
  type: 'sound.play',
  soundId: 'test',
  name: 'Test',
  tags: [],
  volume: 0.8,
  source: 'ui',
  timestamp: 1766172000001,
};

const sent = (status = 200) => ({ result: `sent, ${status}` });

function fakeSecrets(values = {}) {
  return {
    get: async (name) =>
      Object.prototype.hasOwnProperty.call(values, name) ? values[name] : null,
  };
}

async function startServer(handler = null) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const entry = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(entry);
      const reply = handler ? handler(entry) : { status: 200, body: '{"ok":true}' };
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...(reply.headers ?? {}) });
      res.end(reply.body ?? '{"ok":true}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: async () => {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      });
    },
  };
}

test('onSignal sends templates per sound, logs through context.log and returns the send result', async () => {
  const server = await startServer();
  const contextLogs = [];
  try {
    await onEnable({
      settings: {
        url: `${server.url}/global?token=global-secret`,
        method: 'POST',
        headerName: 'Authorization',
        headerValue: 'plain-ignored',
      },
      secrets: fakeSecrets({ 'header.value': 'Bearer header-secret' }),
      log: (line) => contextLogs.push(line),
    });

    assert.equal(await onSignal(realSignal, { choice: null }), false, 'a sound without a choice does nothing');
    assert.equal(await onSignal(realSignal), false, 'a missing context does nothing');
    assert.equal(server.requests.length, 0);

    assert.deepEqual(await onSignal(realSignal, { choice: { url: '', template: 'Discord' } }), sent());
    assert.deepEqual(await onSignal(testSignal, { choice: null, test: true }), sent());
    assert.deepEqual(
      await onSignal(realSignal, {
        choice: { url: `${server.url}/override?token=override-secret&key=1`, template: 'Simple' },
      }),
      sent(),
    );
    assert.deepEqual(
      await onSignal(realSignal, {
        choice: { url: '', body: '{"legacy":"from 0.1.0"}' },
      }),
      sent(),
    );

    // The global template setting applies to Test signals and to choices without a template.
    await onEnable({
      settings: { url: `${server.url}/global?token=global-secret`, method: 'POST', template: 'Discord' },
      secrets: fakeSecrets(),
      log: (line) => contextLogs.push(line),
    });
    assert.deepEqual(await onSignal(testSignal, { choice: null, test: true }), sent());
    assert.deepEqual(await onSignal(realSignal, { choice: { url: '', template: '' } }), sent());
    assert.equal(server.requests.length, 6);

    const [perSound, testRequest, override, legacy, globalTest, globalFallback] = server.requests;
    assert.equal(perSound.method, 'POST');
    assert.equal(perSound.url, '/global?token=global-secret');
    assert.equal(perSound.headers['content-type'], 'application/json');
    assert.equal(perSound.headers.authorization, 'Bearer header-secret');
    assert.deepEqual(JSON.parse(perSound.body), { content: 'Flashbang' });

    assert.equal(testRequest.method, 'POST');
    assert.equal(testRequest.url, '/global?token=global-secret');
    assert.deepEqual(JSON.parse(testRequest.body), testSignal, 'Test sends the full test payload by default');

    assert.equal(override.method, 'POST');
    assert.equal(override.url, '/override?token=override-secret&key=1');
    assert.deepEqual(JSON.parse(override.body), {
      name: 'Flashbang',
      volume: 0.8,
      timestamp: 1766172000000,
    }, 'Simple sends only the three fields, not tags or source');
    assert.deepEqual(Object.keys(JSON.parse(override.body)), ['name', 'volume', 'timestamp']);

    assert.equal(legacy.url, '/global?token=global-secret');
    assert.deepEqual(JSON.parse(legacy.body), realSignal, 'old 0.1.0 body choices fall back to Standard payload');

    assert.deepEqual(JSON.parse(globalTest.body), { content: 'Test' }, 'the global template applies to Test');
    assert.deepEqual(JSON.parse(globalFallback.body), { content: 'Flashbang' });
    assert.equal(globalFallback.headers['content-type'], 'application/json');

    assert.equal(contextLogs.length, 6);
    for (const line of contextLogs) {
      assert.match(line, /^\[sidetone-webhook\] POST http:\/\/127\.0\.0\.1:\d+ -> 200$/);
      assert.equal(line.includes('/global'), false, 'the log hides the request path');
      assert.equal(line.includes('/override'), false, 'the log hides the override path');
    }
    const allLogs = contextLogs.join('\n');
    for (const secret of ['global-secret', 'override-secret', 'header-secret', 'plain-ignored', 'token=', 'hook?']) {
      assert.equal(allLogs.includes(secret), false, `the log does not contain ${secret}`);
    }
  } finally {
    onDisable();
    await server.close();
  }
});

test('onSignal reports missing URLs, unknown templates and HTTP failures without crashing or retrying', async () => {
  const server = await startServer((request) =>
    request.url.startsWith('/fail') ? { status: 500, body: '{"error":"boom"}' } : { status: 200 },
  );
  try {
    await onEnable({ settings: { url: '', method: 'POST', headerName: '' }, secrets: fakeSecrets() });
    await assert.rejects(onSignal(realSignal, { choice: { url: '', template: 'Standard payload' } }), /Webhook URL is missing/);
    await assert.rejects(onSignal(testSignal, { choice: null, test: true }), /Webhook URL is missing/);

    await onEnable({
      settings: {
        url: `${server.url}/ok?token=query-secret`,
        method: 'POST',
        headerName: 'X-Api-Key',
      },
      secrets: fakeSecrets({ 'header.value': 'hidden-key' }),
    });
    await assert.rejects(
      onSignal(realSignal, { choice: { url: '', template: 'Custom' } }),
      (err) => {
        assert.match(
          err.message,
          /Unknown webhook template "Custom"\. Choose one of: Standard payload, Discord, Discord embed, Simple, Telegram, Slack\./,
        );
        assert.equal(err.message.includes('query-secret'), false);
        assert.equal(err.message.includes('hidden-key'), false);
        return true;
      },
    );
    assert.equal(server.requests.length, 0, 'a broken template never reaches the network');

    await onEnable({
      settings: {
        url: `${server.url}/fail?token=query-secret`,
        method: 'POST',
        headerName: 'Authorization',
        template: 'Discord',
      },
      secrets: fakeSecrets({ 'header.value': 'Bearer super-secret' }),
    });
    await assert.rejects(onSignal(realSignal, { choice: { url: '', template: '' } }), (err) => {
      assert.match(err.message, /returned HTTP 500/);
      assert.equal(err.message.includes('query-secret'), false);
      assert.equal(err.message.includes('super-secret'), false);
      return true;
    });
    assert.equal(server.requests.length, 1, 'a failed request is sent once, without retries');
    assert.equal(server.requests[0].headers.authorization, 'Bearer super-secret');
    assert.deepEqual(JSON.parse(server.requests[0].body), { content: 'Flashbang' });
  } finally {
    onDisable();
    await server.close();
  }
});

test('only the fixed Test signal with the host test marker bypasses the per-sound choice', async () => {
  const server = await startServer();
  try {
    await onEnable({ settings: { url: `${server.url}/hook`, method: 'POST', headerName: '' }, secrets: fakeSecrets() });
    const lookalike = { ...realSignal, soundId: 'test', name: 'Real clip', tags: [], source: 'ui', volume: 0.8 };
    const exactCollision = { ...testSignal };
    assert.equal(await onSignal(lookalike, { choice: null }), false, 'a real sound with id test is not the Test button');
    assert.equal(await onSignal(exactCollision, { choice: null }), false, 'the full test shape without the marker is not Test');
    assert.equal(await onSignal(exactCollision, { choice: null, test: false }), false, 'a real sound carries test false');
    assert.equal(await onSignal({ ...testSignal, source: 'deck' }, { choice: null, test: true }), false);
    assert.equal(await onSignal({ ...testSignal, name: 'Other' }, { choice: null, test: true }), false);
    assert.equal(server.requests.length, 0);

    assert.deepEqual(await onSignal(testSignal, { choice: null, test: true }), sent());
    assert.equal(server.requests.length, 1);
    assert.deepEqual(JSON.parse(server.requests[0].body), testSignal);

    assert.deepEqual(await onSignal(lookalike, { choice: { url: '', template: 'Discord' } }), sent());
    assert.equal(server.requests.length, 2);
    assert.deepEqual(JSON.parse(server.requests[1].body), { content: 'Real clip' });

    assert.deepEqual(await onSignal(exactCollision, { choice: { url: '', template: 'Simple' } }), sent());
    assert.equal(server.requests.length, 3);
    assert.deepEqual(JSON.parse(server.requests[2].body), {
      name: 'Test',
      volume: 0.8,
      timestamp: testSignal.timestamp,
    });

    assert.deepEqual(
      await onSignal({ ...testSignal, source: 'deck' }, { choice: { url: '', template: 'Simple' } }),
      sent(),
    );
    assert.equal(server.requests.length, 4);
    assert.deepEqual(JSON.parse(server.requests[3].body), {
      name: 'Test',
      volume: 0.8,
      timestamp: testSignal.timestamp,
    });
  } finally {
    onDisable();
    await server.close();
  }
});

test('Only real sounds skips previews by default, sends them when off, and the Test button still works', async () => {
  const server = await startServer();
  try {
    await onEnable({
      settings: { url: `${server.url}/hook`, method: 'POST', onlyRealSounds: true },
      secrets: fakeSecrets(),
    });
    const preview = { ...realSignal, source: 'preview' };
    assert.equal(
      await onSignal(preview, { choice: { url: '', template: 'Discord' } }),
      false,
      'a preview with a saved choice is skipped by default',
    );
    assert.equal(server.requests.length, 0);

    assert.deepEqual(await onSignal(testSignal, { choice: null, test: true }), sent(), 'Test still sends');
    assert.equal(server.requests.length, 1);
    assert.deepEqual(JSON.parse(server.requests[0].body), testSignal);

    for (const source of ['deck', 'hotkey', 'ui']) {
      assert.deepEqual(
        await onSignal({ ...realSignal, source }, { choice: { url: '', template: 'Discord' } }),
        sent(),
        `${source} sends`,
      );
    }
    assert.equal(server.requests.length, 4);
    assert.equal(
      await onSignal(preview, { choice: null }),
      false,
      'a skipped preview without a choice still does nothing',
    );
    assert.equal(server.requests.length, 4);

    await onEnable({
      settings: { url: `${server.url}/hook`, method: 'POST', onlyRealSounds: false },
      secrets: fakeSecrets(),
    });
    assert.deepEqual(
      await onSignal(preview, { choice: { url: '', template: 'Discord' } }),
      sent(),
      'turning Only real sounds off sends previews with a choice',
    );
    assert.equal(server.requests.length, 5);
    assert.deepEqual(JSON.parse(server.requests[4].body), { content: 'Flashbang' });
  } finally {
    onDisable();
    await server.close();
  }
});

test('the extra header value comes from context.secrets; plain settings are only a fallback without secrets', async () => {
  const server = await startServer();
  try {
    await onEnable({
      settings: {
        url: `${server.url}/hook`,
        method: 'POST',
        headerName: 'X-Token',
        headerValue: 'plain-old',
      },
      secrets: fakeSecrets({ 'header.value': 'secret-value' }),
    });
    assert.deepEqual(await onSignal(realSignal, { choice: { url: '', template: 'Simple' } }), sent());
    assert.equal(server.requests[0].headers['x-token'], 'secret-value');
    assert.equal(server.requests[0].body.includes('plain-old'), false);

    await onEnable({
      settings: {
        url: `${server.url}/hook`,
        method: 'POST',
        headerName: 'X-Token',
        headerValue: 'plain-old',
      },
      secrets: fakeSecrets({}),
    });
    await assert.rejects(
      onSignal(realSignal, { choice: { url: '', template: 'Simple' } }),
      /Set both the extra header name and the extra header value/,
      'with context.secrets the old plain value is not used as a fallback',
    );
    assert.equal(server.requests.length, 1);

    await onEnable({
      settings: { url: `${server.url}/hook`, method: 'POST', headerName: 'X-Token', headerValue: ' legacy-plain ' },
    });
    assert.deepEqual(await onSignal(realSignal, { choice: { url: '', template: 'Simple' } }), sent());
    assert.equal(server.requests[1].headers['x-token'], 'legacy-plain', 'a host without secrets still works');
  } finally {
    onDisable();
    await server.close();
  }
});

test('a redirect never forwards the extra header or body to another origin', async () => {
  const target = await startServer();
  const redirector = await startServer((request) =>
    request.url.startsWith('/start')
      ? { status: 307, headers: { location: `${target.url}/stolen` }, body: '' }
      : { status: 200 },
  );
  try {
    await onEnable({
      settings: {
        url: `${redirector.url}/start`,
        method: 'POST',
        headerName: 'X-Webhook-Token',
      },
      secrets: fakeSecrets({ 'header.value': 'redirect-secret' }),
    });
    await assert.rejects(
      onSignal(realSignal, { choice: { url: '', template: 'Standard payload' } }),
      (err) => {
        assert.match(err.message, /returned HTTP 307; redirects are not followed/);
        assert.equal(err.message.includes('redirect-secret'), false);
        return true;
      },
    );
    assert.equal(redirector.requests.length, 1);
    assert.equal(target.requests.length, 0, 'the redirect target receives no header or body');
  } finally {
    onDisable();
    await redirector.close();
    await target.close();
  }
});

test('the manifest and repository files match the webhook extension contract', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../sidetone-extension.json', import.meta.url), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.id, 'sidetone-webhook');
  assert.equal(manifest.name, 'Webhook');
  assert.equal(manifest.version, '0.3.0');
  assert.equal(pkg.version, '0.3.0');
  assert.equal(manifest.entry, 'main.mjs');
  assert.equal(manifest.icon, 'icon.png');
  assert.deepEqual(manifest.permissions, [
    { name: 'network', reason: 'Send sound events to your own webhook URL' },
  ]);
  assert.deepEqual(manifest.triggers, ['sound.play']);
  assert.equal(manifest.sounds, 'any');
  assert.deepEqual(Object.keys(manifest.settings.properties), [
    'url',
    'method',
    'onlyRealSounds',
    'template',
    'headerName',
  ]);
  assert.deepEqual(manifest.settings.properties.method.enum, ['POST', 'GET']);
  const onlyRealSounds = manifest.settings.properties.onlyRealSounds;
  assert.equal(onlyRealSounds.type, 'boolean');
  assert.equal(onlyRealSounds.default, true);
  assert.equal('headerValue' in manifest.settings.properties, false, 'the plain header value setting is gone');
  assert.deepEqual(manifest.secrets, [
    {
      name: 'header.value',
      title: 'Extra header value',
      description:
        'Optional value for the extra header name. Stored encrypted by the host and never logged. The old plain header value from 0.2.x is moved here on update.',
      migrateFrom: 'headerValue',
    },
  ]);
  const globalTemplate = manifest.settings.properties.template;
  assert.deepEqual(globalTemplate.enum, TEMPLATE_NAMES);
  assert.deepEqual(globalTemplate.enumLabels, TEMPLATE_LABELS);
  assert.deepEqual(globalTemplate.enumDescriptions, TEMPLATE_DESCRIPTIONS);
  assert.equal(globalTemplate.enumLabels.length, globalTemplate.enum.length);
  assert.equal(globalTemplate.enumDescriptions.length, globalTemplate.enum.length);
  assert.equal(globalTemplate.default, DEFAULT_TEMPLATE_NAME);
  assert.match(globalTemplate.description, /per-sound choice overrides/);
  assert.deepEqual(Object.keys(manifest.soundSettings.properties), ['url', 'template']);
  const soundTemplate = manifest.soundSettings.properties.template;
  assert.deepEqual(soundTemplate.enum, TEMPLATE_NAMES);
  assert.deepEqual(soundTemplate.enumLabels, TEMPLATE_LABELS);
  assert.deepEqual(soundTemplate.enumDescriptions, TEMPLATE_DESCRIPTIONS);
  assert.equal(soundTemplate.enumLabels.length, soundTemplate.enum.length);
  assert.equal(soundTemplate.enumDescriptions.length, soundTemplate.enum.length);
  assert.equal(soundTemplate.default, DEFAULT_TEMPLATE_NAME);
  assert.match(soundTemplate.description, /Overrides the global Template setting/);
  assert.equal('body' in manifest.soundSettings.properties, false, 'the free JSON body field is gone');
  assert.equal(manifest.settings.additionalProperties, false);
  assert.equal(manifest.soundSettings.additionalProperties, false);

  const icon = fs.readFileSync(new URL('../icon.png', import.meta.url));
  assert.deepEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const license = fs.readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
  assert.match(license, /^MIT License/);
  assert.match(license, /Permission is hereby granted/);
});
