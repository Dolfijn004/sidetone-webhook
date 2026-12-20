# Sidetone Webhook

A Sidetone extension that sends one HTTP request when a sound plays. It uses
the normal Sidetone extension features: global settings, per-sound choices
with `soundSettings`, `sounds`, and `onSignal(signal, { choice })`.

- Extension id: `sidetone-webhook`
- Version: `0.1.0`
- Permission: `network` ("Send sound events to your own webhook URL")
- Trigger: `sound.play`
- License: MIT

## Install

1. Make a release of this repository with tag `v0.1.0` and asset
   `sidetone-webhook-0.1.0.zip` plus its `.sha256` file. The zip root contains
   `sidetone-extension.json`, `icon.png`, `main.mjs` and `lib/request.mjs`.
2. Add the release to the Sidetone extension index.
3. In Sidetone, open **Extensions** and install **Webhook**.
4. Open **Details** to see the permissions. The view shows "Use the network"
   with the reason "Send sound events to your own webhook URL"; the app shows
   permissions in plain words and has no separate accept step.
5. Fill in the global webhook URL, method and optional extra header, then press
   **Save settings**.
6. Close **Details**, turn **Webhook** on, open **Details** again and press
   **Test**. The Test button is available while the extension is on and ready.
   For a real sound, save a per-sound choice and play that sound.

For local development, Sidetone's extension test mode (`npm run start:extensions`
in the Sidetone repository) serves `tests/fixtures/extensions/test-index.json`
and the zips listed there from `tests/fixtures/extensions/`. Add the webhook
entry and zip there and use a separate `SIDETONE_USER_DATA` folder. Never point
the extension at a real endpoint while testing; use a local test server (see
the "Own script" example below).

## Global settings

| Setting | What it does |
| --- | --- |
| Webhook URL | The URL that receives requests. Required before a request can be sent. |
| Method | `POST` sends a JSON body. `GET` sends the URL without a body. |
| Extra header name | Optional header name, for example `Authorization`. Leave both header fields empty for no extra header. |
| Extra header value | Optional header value. It is never logged. |

The **Test** button in the extension's detail view sends a test request to the
global URL with the global method and extra header. It sends the fixed test
signal (`type: "sound.play"`, `soundId: "test"`, `name: "Test"`, `tags: []`,
`volume: 0.8`, `source: "ui"`, a new `timestamp`). The host passes `choice: null`
as the handler context, not as part of the signal body. Per-sound URL overrides
and body templates are not used by the Test button because a test has no sound
choice. The extension only treats a signal as this Test signal when the whole
test shape matches; a real sound keeps its normal per-sound rule.

## Per-sound choices

The manifest uses `"sounds": "any"`, so every sound in the library appears in
the **Per sound** section. For each sound:

- **Use for this sound**: turns sending on or off for that sound. A sound
  without a choice stays in the list, but sends no request. The extension still
  receives its signal and ignores it.
- **URL override**: sends this sound to another URL. Leave it empty to use the
  global URL. The override must be an `http://` or `https://` URL.
- **JSON body template**: optional single-line JSON for `POST`. An empty
  template sends the full `sound.play` payload. A non-empty template replaces
  that payload. For `GET` the template is checked for valid JSON but no body is
  sent.

### Default payload

```json
{
  "type": "sound.play",
  "soundId": "abc123",
  "name": "Flashbang",
  "tags": ["meme"],
  "volume": 0.8,
  "source": "deck",
  "timestamp": 1766172000000
}
```

`volume` is the effective playback volume from 0 to 1. `source` is one of
`deck`, `hotkey`, `ui`, `preview`.

### JSON body templates

Templates are JSON with placeholders:

| Placeholder | Value |
| --- | --- |
| `{{type}}` | `sound.play` |
| `{{soundId}}` | Id of the sound |
| `{{name}}` | Display name of the sound |
| `{{tags}}` | JSON array of tags |
| `{{volume}}` | Effective volume, 0 to 1 |
| `{{source}}` | Playback source |
| `{{timestamp}}` | Unix time in milliseconds |
| `{{choice.<field>}}` | A field from the saved choice for this sound (for example `{{choice.url}}` or `{{choice.body}}`) |
| `{{choice}}` | The whole saved choice object |

Inside a JSON string, a placeholder is escaped as text. Outside a string, the
value is written as JSON. Both quoted text and unquoted arrays/numbers work:

```json
{"content":"Now playing: {{name}}","tags":{{tags}},"volume":{{volume}},"at":{{timestamp}}}
```

An unknown placeholder, a missing choice field, or invalid JSON gives a clear
error in the extension status instead of crashing. Strings inside quotes are
escaped, so quotes and line breaks in a sound name do not break the JSON.

## Examples

### Home Assistant

Create an automation with a webhook trigger (`webhook_id:
sidetone_sound_played`) and use:

- URL: `http://homeassistant.local:8123/api/webhook/sidetone_sound_played`
- Method: `POST`
- Extra header: empty
- Body template: `{"sound":"{{name}}","volume":{{volume}},"tags":{{tags}},"at":{{timestamp}}}`

The automation can use the JSON values in its actions, for example to start a
light scene when a specific sound plays.

### Discord webhook

Create a webhook in a Discord channel and copy its URL.

- URL: the Discord webhook URL
- Method: `POST`
- Extra header: empty (Discord needs the JSON content type; the extension sets it for POST)
- Body template: `{"content":"Now playing: {{name}}"}`

The Discord webhook URL contains a token in its path. The extension logs only
the method, the origin and the status; the path, query, fragment, header values
and body never appear in logs or error messages. Keep the URL private anyway.
Discord rate limits requests: the extension does not retry, so a rate-limited
request shows an HTTP error in the extension status.

### Own script

Run a small local server:

```js
import http from 'node:http';

http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    console.log(req.method, req.url, body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
}).listen(8787, '127.0.0.1', () => {
  console.log('Webhook test server on http://127.0.0.1:8787/hook');
});
```

Use it in Sidetone:

- URL: `http://127.0.0.1:8787/hook`
- Method: `POST`
- Extra header: optional, for example `X-Webhook-Token` with your own secret
- Body template: empty for the full payload, or `{"sound":"{{name}}","tags":{{tags}}}`

For a service that only needs a trigger, choose `GET` and keep the body
template empty.

## Errors, timeout and logging

- A request has a timeout of 5 seconds. There are no retries.
- Missing URL, an invalid URL, an incomplete extra header, invalid JSON, an
  unknown placeholder, an HTTP status outside 200-299, a network error or a
  timeout all give a clear error in the extension status (or Test result). The
  extension keeps running and is not crashed.
- HTTP status codes 200-299 are accepted, including `204 No Content`.
- Log lines and error messages show only the URL origin (scheme, host and
  port), never the path, query, fragment or login details. A success log looks
  like `[sidetone-webhook] POST https://host -> 200`. This keeps path tokens such
  as Discord webhook tokens and Home Assistant webhook ids out of the logs and
  the extension status. Header values, the body and secrets are never logged.
  Prefer the extra header for secrets; a webhook URL can still appear in server
  logs.

## Development

There are no runtime dependencies. Run the unit tests with:

```bash
npm test
```

Tests cover request building (URL, method, headers, body, templates, errors),
timeouts and no-retry behavior, secret-safe logs, and local HTTP requests from
`main.mjs`.
