# Sidetone Webhook

A Sidetone extension that sends one HTTP request when a sound plays. It uses
the normal Sidetone extension features: global settings, per-sound choices
with `soundSettings`, `sounds`, and `onSignal(signal, { choice, test })`.

- Extension id: `sidetone-webhook`
- Version: `0.2.1`
- Permission: `network` ("Send sound events to your own webhook URL")
- Trigger: `sound.play`
- License: MIT

## Install

1. Make a release of this repository with tag `v0.2.1` and asset
   `sidetone-webhook-0.2.1.zip` plus its `.sha256` file. The zip root contains
   `sidetone-extension.json`, `icon.png`, `main.mjs`, `lib/request.mjs` and
   `lib/templates.mjs`.
2. Add the release to the Sidetone extension index.
3. In Sidetone, open **Extensions** and install **Webhook**.
4. Open **Details** to see the permissions. The view shows "Use the network"
   with the reason "Send sound events to your own webhook URL"; the app shows
   permissions in plain words and has no separate accept step.
5. Fill in the global webhook URL, method, optional template and optional
   extra header, then press **Save settings**.
6. Close **Details**, turn **Webhook** on, open **Details** again and press
   **Test**. The Test button is available while the extension is on and ready.
   For a real sound, save a per-sound choice, pick a template and play that
   sound.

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
| Template | Template for the Test button and for saved sounds without a template. The select shows a short label and a body example under the chosen option. Defaults to `Standard payload`. |
| Extra header name | Optional header name, for example `Authorization`. Leave both header fields empty for no extra header. |
| Extra header value | Optional header value. It is never logged. |

The **Test** button in the extension's detail view sends a test request to the
global URL with the global method, template and extra header. It sends the
fixed test signal (`type: "sound.play"`, `soundId: "test"`, `name: "Test"`,
`tags: []`, `volume: 0.8`, `source: "ui"`, a new `timestamp`). The host passes
`{ choice: null, test: true }` as the handler context, not as part of the
signal body. A per-sound URL override is not used by the Test button because a
test has no sound choice. The extension only treats a signal as Test when
`context.test === true` and the whole test shape matches. A real library sound
has `context.test === false`, even when its id and name look like the test
payload, and keeps its normal per-sound rule.

## Per-sound choices

The manifest uses `"sounds": "any"`, so every sound in the library appears in
the **Per sound** section. For each sound:

- **Use for this sound**: turns sending on or off for that sound. A sound
  without a choice stays in the list, but sends no request. The extension still
  receives its signal and ignores it.
- **URL override**: sends this sound to another URL. Leave it empty to use the
  global URL. The override must be an `http://` or `https://` URL.
- **Template**: choose the JSON body for this sound from a list. The default is
  `Standard payload`. The choices are `Standard payload`, `Discord` and `Simple`.
  Each option has a short label, such as `Simple (name, volume, time)`, and the
  app shows a compact body example under the selected option, for example
  `Example body: {"content":"<sound name>"}`.

The form has no free JSON text field. The template list lives in the extension
itself; see [Adding a template](#adding-a-template).

### Default payload

`Standard payload` sends the full `sound.play` payload:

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

### Templates

The Template select uses three display strings from the manifest. The stored
value stays the template name, so saved choices and error messages keep using
`Standard payload`, `Discord` and `Simple`.

| Template name | Label in the app | Example shown under the select |
| --- | --- | --- |
| Standard payload | Standard (name, tags, volume, time) | `Example body: {"type":"sound.play","soundId":"<id>","name":"<sound name>","tags":["<tag>"],"volume":0.8,"source":"deck","timestamp":1766172000000}` |
| Discord | Discord (message with sound name) | `Example body: {"content":"<sound name>"}` |
| Simple | Simple (name, volume, time) | `Example body: {"name":"<sound name>","volume":0.8,"timestamp":1766172000000}` |

`Standard payload` sends the full payload shown above. Discord shows the sound
name as a channel message: for Flashbang the body is `{"content":"Flashbang"}`.
`Simple` sends only `name`, `volume` and `timestamp`: for Flashbang at volume
0.8 the body is `{"name":"Flashbang","volume":0.8,"timestamp":1766172000000}`.

The labels and examples use the optional `enumLabels` and `enumDescriptions`
keywords in the manifest's template property. The Sidetone host on the
`extensions-infrastructure` branch reads these optional arrays and shows the
example under the selected option. On an older host the select falls back to the
stored template names and shows no example; requests and saved choices are the
same.

All bodies are JSON encoded by the extension, so quotes, backslashes and line
breaks in a sound name stay valid JSON. With `GET` no body is sent; the template
setting is not included in the URL. A per-sound Template choice wins over the
global Template setting. The global Template setting applies to Test and to
saved choices without a template. A choice from version 0.1.0 with an old custom
`body` string counts as a choice without a template: the old body is ignored
and the global template is used. An unknown template name gives a clear error in
the extension status.

### Adding a template

The template list is in `lib/templates.mjs`. Add one template like this:

1. Add an object to `WEBHOOK_TEMPLATES` with a unique `name`, a short `label`,
   a compact `description` with a body example, and a `build(signal)` function
   that returns the JSON payload. For example:

   ```js
   {
     name: 'Compact',
     label: 'Compact (name, time)',
     description: 'Example body: {"sound":"<sound name>","at":1766172000000}',
     build: (signal) => ({ sound: signal.name, at: signal.timestamp }),
   },
   ```

2. Add the exact name, label and description at the same index in
   `sidetone-extension.json`, in both `settings.properties.template` and
   `soundSettings.properties.template`. Use the `enum`, `enumLabels` and
   `enumDescriptions` lists. The stored value stays the `enum` entry.
3. Add a row to the table above and a small test in `tests/templates.test.mjs`.
4. Run `npm test`. The tests check that the manifest names, labels and examples
   match the template list in the same order, and that every template builds
   valid JSON.

## Examples

### Discord webhook

Create a webhook in a Discord channel and copy its URL.

- URL: the Discord webhook URL
- Method: `POST`
- Extra header: empty (Discord needs the JSON content type; the extension sets it for POST)
- Template: `Discord` for the sounds that should post a message (or in the global settings for Test)

For a sound named Flashbang the request body is `{"content":"Flashbang"}`.
Discord displays that as a normal channel message.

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
- Template: `Standard payload`, `Discord` or `Simple`
- Extra header: optional, for example `X-Webhook-Token` with your own secret

For a service that only needs a trigger, choose `GET`. The request then has no
body.

### Home Assistant

Create an automation with a webhook trigger (`webhook_id:
sidetone_sound_played`) and use:

- URL: `http://homeassistant.local:8123/api/webhook/sidetone_sound_played`
- Method: `POST`
- Extra header: empty
- Template: `Standard payload` or `Simple`

The automation can use the JSON values in its actions, for example
`name`, `volume`, `tags` and `timestamp` with `Standard payload`, or start a
light scene when a specific sound plays. If you need another JSON shape, add a
template as described in [Adding a template](#adding-a-template).

## Errors, timeout and logging

- A request has a timeout of 5 seconds. There are no retries.
- Missing URL, an invalid URL, an incomplete extra header, an unknown template,
  an HTTP status outside 200-299, a network error or a timeout all give a clear
  error in the extension status (or Test result). The extension keeps running
  and is not crashed.
- HTTP status codes 200-299 are accepted, including `204 No Content`.
- Redirects are not followed. A 3xx response is an error, so the extra header
  (for example a secret token) and the body never go to another origin or to
  plain HTTP.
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

Tests cover the template list and payloads, request building (URL, method,
headers, templates, old choices, errors), timeouts and no-retry behavior,
secret-safe logs, and local HTTP requests from `main.mjs`. The manifest checks
keep the template names, labels and examples in `lib/templates.mjs` and
`sidetone-extension.json` in sync; update this README by hand when you add a
template. The helper modules carry the host's cache-busting tag, so an
extension update in a running app loads the new request and template files at
the next enable.
