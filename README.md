# Sidetone Webhook

A Sidetone extension that sends one HTTP request when a sound plays. It uses
the normal Sidetone extension features: global settings, per-sound choices
with `soundSettings`, `sounds`, declared secrets, and
`onSignal(signal, { choice, test })`.

- Extension id: `sidetone-webhook`
- Version: `0.3.0`
- Permission: `network` ("Send sound events to your own webhook URL")
- Trigger: `sound.play`
- License: MIT

## Install

1. Run `node scripts/build-release.mjs` and make a release of this repository
   with tag `v0.3.0` and the generated asset `dist/sidetone-webhook-0.3.0.zip`
   plus `dist/sidetone-webhook-0.3.0.zip.sha256`. The script fixes entry order,
   timestamps, compression and file modes, so the same sources always give the
   same SHA-256 as the Sidetone index entry. The zip root contains
   `sidetone-extension.json`, `icon.png`, `main.mjs`, `lib/request.mjs` and
   `lib/templates.mjs`.
2. Add the release to the Sidetone extension index.
3. In Sidetone, open **Extensions** and install **Webhook**.
4. Open **Details** to see the permissions. The view shows "Use the network"
   with the reason "Send sound events to your own webhook URL"; the app shows
   permissions in plain words and has no separate accept step.
5. Fill in the global webhook URL, method, **Only real sounds**, optional
   template and optional extra header name, then press **Save settings**.
6. If you need an extra header, open **Secrets** on the details page and save
   **Extra header value** (the declared secret `header.value`). The value is
   stored encrypted by the Sidetone host and never written to the settings.
7. Close **Details**, turn **Webhook** on, open **Details** again and press
   **Test**. The Test button is available while the extension is on and ready.
   For a real sound, save a per-sound choice, pick a template and play that
   sound. **Last activity** in the details page shows `sent, 200` after a
   successful send or the error code after a failure.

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
| Only real sounds | Default on. Ignores signals with `source: "preview"` (the editor preview and the headphone preview button). Turn it off to send previews that have a per-sound choice. The Test button always works. |
| Template | Template for the Test button and for saved sounds without a template. The select shows a short label and a body example under the chosen option. Defaults to `Standard payload`. |
| Extra header name | Optional header name, for example `Authorization`. Leave it empty (and the secret empty) for no extra header. |

The extra header value is not a plain setting. It is the declared secret
`header.value`, titled **Extra header value** in the **Secrets** section of the
details page. The extension reads it with `context.secrets.get('header.value')`
and keeps it in memory only while active.

### Updating from 0.2.x

Version 0.2.x stored the extra header value as plain text in the `headerValue`
setting. The 0.3.0 manifest declares `header.value` with
`migrateFrom: "headerValue"`. When the Sidetone host updates 0.2.x in place, it
reads the old plain value, encrypts it into the host's secret store and removes
`headerValue` from the saved settings. If the host's encrypted store is not
available, the update is refused with `SECRET_STORE_UNAVAILABLE` and the old
0.2.x version keeps working with its old setting. If the secret is already
configured, only the old plain setting is removed. After updating, check the
**Secrets** section: if the old setting was empty, save the value there. On a
host without `context.secrets` the extension falls back to the old plain
setting, but current hosts with secrets never do.

### Test button, previews and real sounds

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

With **Only real sounds** on (the default), a signal with
`source: "preview"` is skipped before any request is sent, even when the sound
has a saved choice. That covers the editor preview and the headphone preview
button. The Test signal always works through `context.test === true`. Sounds
from `deck`, `hotkey` and `ui` send normally. With the setting off, previews
with a saved choice send like a normal sound; a preview without a choice still
does nothing.

## Per-sound choices

The manifest uses `"sounds": "any"`, so every sound in the library appears in
the **Per sound** section. For each sound:

- **Use for this sound**: turns sending on or off for that sound. A sound
  without a choice stays in the list, but sends no request. The extension still
  receives its signal and ignores it.
- **URL override**: sends this sound to another URL. Leave it empty to use the
  global URL. The override must be an `http://` or `https://` URL.
- **Template**: choose the JSON body for this sound from a list. The default is
  `Standard payload`. The choices are `Standard payload`, `Discord`,
  `Discord embed`, `Simple`, `Telegram` and `Slack`. Each option has a short
  label and the app shows a compact body example under the selected option.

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
`Standard payload`, `Discord`, `Discord embed`, `Simple`, `Telegram` and
`Slack`.

| Template name | Label in the app | Example body shown under the select |
| --- | --- | --- |
| Standard payload | Standard (name, tags, volume, time) | `{"type":"sound.play","soundId":"<id>","name":"<sound name>","tags":["<tag>"],"volume":0.8,"source":"deck","timestamp":1766172000000}` |
| Discord | Discord (message with sound name) | `{"content":"<sound name>"}` |
| Discord embed | Discord embed (colored embed) | `{"embeds":[{"description":"<sound name>","color":5793266}]}` |
| Simple | Simple (name, volume, time) | `{"name":"<sound name>","volume":0.8,"timestamp":1766172000000}` |
| Telegram | Telegram (message text) | `{"text":"<sound name>"}` |
| Slack | Slack (message text) | `{"text":"<sound name>"}` |

`Standard payload` sends the full payload shown above. `Discord` shows the
sound name as a channel message: for Flashbang the body is
`{"content":"Flashbang"}`. `Discord embed` posts a colored embed with the sound
name as its description; color `5793266` is `#5865F2` (Discord blurple).
`Simple` sends only `name`, `volume` and `timestamp`. `Telegram` and `Slack`
send `{"text":"<sound name>"}`, the field both services use for a plain message.

All bodies are JSON encoded by the extension, so quotes, backslashes and line
breaks in a sound name stay valid JSON. With `GET` no body is sent; the template
setting is not included in the URL. A per-sound Template choice wins over the
global Template setting. The global Template setting applies to Test and to
saved choices without a template. A choice from version 0.1.0 with an old custom
`body` string counts as a choice without a template: the old body is ignored
and the global template is used. An unknown template name gives a clear error in
the extension status.

`ntfy` is not included: its JSON publish endpoint expects the topic in the JSON
body (not only in the URL), and its plain publish endpoint expects a non-JSON
text body, while every template here produces a JSON body and receives only the
sound signal. Without a topic setting it cannot work with a URL alone.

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
- Template: `Discord` for short channel messages, or `Discord embed` for a colored embed (global setting for Test, or per sound)

For a sound named Flashbang, `Discord` sends `{"content":"Flashbang"}` and
`Discord embed` sends
`{"embeds":[{"description":"Flashbang","color":5793266}]}`.

The Discord webhook URL contains a token in its path. The extension logs only
the method, the origin and the status; the path, query, fragment, header values
and body never appear in logs or error messages. Keep the URL private anyway.
Discord rate limits requests: the extension does not retry, so a rate-limited
request shows an HTTP error in the extension status.

### Telegram

Create a bot with BotFather, start a chat with it and get the chat id.

- URL: `https://api.telegram.org/bot<bot-token>/sendMessage?chat_id=<chat-id>`
- Method: `POST`
- Template: `Telegram`
- Extra header: empty

Telegram returns the message JSON with status 200, so the Send result is
`sent, 200`. The bot token is part of the URL path and the chat id is in the
query; the extension's logs and errors show only `https://api.telegram.org`.
Keep the URL private. If your chat needs another field, add a template; the
three built-in fields are enough for a plain message.

### Slack

Create an incoming webhook for a Slack app and pick a channel.

- URL: the incoming webhook URL (`https://hooks.slack.com/services/...`)
- Method: `POST`
- Template: `Slack`
- Extra header: empty

Slack accepts `{"text":"Flashbang"}` and replies `ok` with status 200, so the
Send result is `sent, 200`. The webhook URL is itself a secret in its path;
logs show only `https://hooks.slack.com`.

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
- Template: any template above
- Extra header: optional, for example header name `X-Webhook-Token` with the value saved as the **Extra header value** secret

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

## Errors, timeout, result and logging

- A request has a timeout of 5 seconds. There are no retries.
- Missing URL, an invalid URL, an incomplete extra header, an unknown template,
  an HTTP status outside 200-299, a network error or a timeout all give a clear
  error in the extension status (or Test result). The extension keeps running
  and is not crashed.
- HTTP status codes 200-299 are accepted, including `204 No Content`.
- A successful `onSignal` returns `{ result: 'sent, <status>' }`, for example
  `{ result: 'sent, 200' }`. The Sidetone host stores this as the `Last activity`
  detail, so the details page shows `Last activity: 17:05, sent, 200`. A skipped
  signal (no choice, or a skipped preview) returns `false` and sends nothing;
  the host treats `false` as ignored and leaves the last recorded activity
  unchanged, so a preview does not erase the last `sent, 200`. A failed request
  throws, so the host records the failure code in `Last activity` and in
  `Last error`, with the clear message.
- When the host passes `context.log`, log lines go there so the details page's
  **Show log** button shows them; otherwise they go to `console.log`. A success
  log line looks like `[sidetone-webhook] POST https://host -> 200`.
- Redirects are not followed. A 3xx response is an error, so the extra header
  (for example a secret token) and the body never go to another origin or to
  plain HTTP.
- Log lines and error messages show only the URL origin (scheme, host and
  port), never the path, query, fragment or login details. This keeps path tokens
  such as Telegram bot tokens, Discord webhook tokens, Slack webhook URLs and
  Home Assistant webhook ids out of the logs and the extension status. Header
  values, the body and secrets are never logged. Prefer the extra header for
  secrets; a webhook URL can still appear in server logs.

## Development

There are no runtime dependencies. Run the unit tests with:

```bash
npm test
```

Run the release build with `node scripts/build-release.mjs` (or `npm run build`);
it writes `dist/sidetone-webhook-<version>.zip` and its `.sha256` file.

Tests cover the template list and payloads, request building (URL, method,
headers, templates, old choices, errors), timeouts and no-retry behavior,
secret-safe logs, preview skipping, the secret-backed extra header, the send
result, and local HTTP requests from `main.mjs`. The manifest checks keep the
template names, labels and examples in `lib/templates.mjs` and
`sidetone-extension.json` in sync, and check the secret declaration and version;
update this README by hand when you add a template. The helper modules carry
the host's cache-busting tag, so an extension update in a running app loads the
new request and template files at the next enable.
