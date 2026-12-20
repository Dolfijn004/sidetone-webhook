import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TEMPLATE_NAME,
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
  TEMPLATE_NAMES,
  WEBHOOK_TEMPLATES,
  buildTemplatePayload,
  normalizeTemplateName,
  templateNameFor,
} from '../lib/templates.mjs';

const signal = {
  type: 'sound.play',
  soundId: 'abc123',
  name: 'Flashbang',
  tags: ['meme', 'loud'],
  volume: 0.8,
  source: 'deck',
  timestamp: 1766172000000,
};

test('the template list has unique names, clear labels, body examples and a payload builder for every template', () => {
  assert.equal(DEFAULT_TEMPLATE_NAME, 'Standard payload');
  assert.deepEqual(TEMPLATE_NAMES, [
    'Standard payload',
    'Discord',
    'Discord embed',
    'Simple',
    'Telegram',
    'Slack',
  ]);
  assert.deepEqual(TEMPLATE_LABELS, [
    'Standard (name, tags, volume, time)',
    'Discord (message with sound name)',
    'Discord embed (colored embed)',
    'Simple (name, volume, time)',
    'Telegram (message text)',
    'Slack (message text)',
  ]);
  assert.deepEqual(TEMPLATE_DESCRIPTIONS, [
    'Example body: {"type":"sound.play","soundId":"<id>","name":"<sound name>","tags":["<tag>"],"volume":0.8,"source":"deck","timestamp":1766172000000}',
    'Example body: {"content":"<sound name>"}',
    'Example body: {"embeds":[{"description":"<sound name>","color":5793266}]}',
    'Example body: {"name":"<sound name>","volume":0.8,"timestamp":1766172000000}',
    'Example body: {"text":"<sound name>"}',
    'Example body: {"text":"<sound name>"}',
  ]);
  assert.equal(new Set(TEMPLATE_NAMES).size, TEMPLATE_NAMES.length);
  assert.equal(new Set(TEMPLATE_LABELS).size, TEMPLATE_LABELS.length);
  assert.equal(TEMPLATE_NAMES.includes(DEFAULT_TEMPLATE_NAME), true);
  assert.equal(TEMPLATE_LABELS.length, TEMPLATE_NAMES.length);
  assert.equal(TEMPLATE_DESCRIPTIONS.length, TEMPLATE_NAMES.length);
  for (const template of WEBHOOK_TEMPLATES) {
    assert.equal(typeof template.name, 'string');
    assert.equal(template.name.trim(), template.name);
    assert.notEqual(template.name, '');
    assert.equal(typeof template.label, 'string');
    assert.equal(template.label.trim(), template.label);
    assert.notEqual(template.label, '');
    assert.equal(typeof template.description, 'string');
    assert.match(template.description, /^Example body: \{.*\}$/);
    assert.equal(typeof template.build, 'function');
    assert.equal(typeof JSON.stringify(template.build(signal)), 'string');
  }
});

test('Standard payload keeps the full sound.play payload', () => {
  const payload = buildTemplatePayload('Standard payload', signal);
  assert.deepEqual(payload, signal);
  assert.deepEqual(Object.keys(payload), ['type', 'soundId', 'name', 'tags', 'volume', 'source', 'timestamp']);
  assert.equal(JSON.stringify(payload), JSON.stringify(signal));
});

test('Discord sends only a content field with the sound name, escaped by JSON', () => {
  const payload = buildTemplatePayload('Discord', signal);
  assert.deepEqual(payload, { content: 'Flashbang' });
  assert.deepEqual(Object.keys(payload), ['content']);
  assert.equal(JSON.stringify(payload), '{"content":"Flashbang"}');

  const tricky = { ...signal, name: 'Say "hi"\\now\nline' };
  const trickyPayload = buildTemplatePayload('Discord', tricky);
  assert.deepEqual(trickyPayload, { content: tricky.name });
  assert.equal(JSON.parse(JSON.stringify(trickyPayload)).content, tricky.name);
});

test('Simple sends only name, volume and timestamp', () => {
  const payload = buildTemplatePayload('Simple', signal);
  assert.deepEqual(payload, { name: 'Flashbang', volume: 0.8, timestamp: 1766172000000 });
  assert.deepEqual(Object.keys(payload), ['name', 'volume', 'timestamp']);
  assert.equal(JSON.stringify(payload), '{"name":"Flashbang","volume":0.8,"timestamp":1766172000000}');
});

test('Discord embed sends a colored embed description with the sound name', () => {
  const payload = buildTemplatePayload('Discord embed', signal);
  assert.deepEqual(payload, { embeds: [{ description: 'Flashbang', color: 5793266 }] });
  assert.equal(
    JSON.stringify(payload),
    '{"embeds":[{"description":"Flashbang","color":5793266}]}',
  );
  const tricky = { ...signal, name: 'Say "hi"\\now\nline' };
  assert.equal(buildTemplatePayload('Discord embed', tricky).embeds[0].description, tricky.name);
});

test('Telegram and Slack send a text field with the sound name', () => {
  for (const name of ['Telegram', 'Slack']) {
    const payload = buildTemplatePayload(name, signal);
    assert.deepEqual(payload, { text: 'Flashbang' }, name);
    assert.deepEqual(Object.keys(payload), ['text'], name);
    assert.equal(JSON.stringify(payload), '{"text":"Flashbang"}', name);
    const tricky = { ...signal, name: 'Say "hi"\\now\nline' };
    assert.equal(JSON.parse(JSON.stringify(buildTemplatePayload(name, tricky))).text, tricky.name, name);
  }
});

test('unknown templates give a clear error', () => {
  assert.throws(
    () => buildTemplatePayload('Custom', signal),
    /Unknown webhook template "Custom"\. Choose one of: Standard payload, Discord, Discord embed, Simple, Telegram, Slack\./,
  );
  assert.throws(() => buildTemplatePayload('', signal), /Unknown webhook template ""/);
  assert.throws(() => buildTemplatePayload('discord', signal), /Unknown webhook template "discord"/);
});

test('template selection prefers the per-sound choice, then the global setting, then Standard payload', () => {
  assert.equal(templateNameFor({ template: 'Discord' }, { template: 'Simple' }), 'Simple');
  assert.equal(templateNameFor({ template: 'Discord' }, { url: '', template: '  Discord  ' }), 'Discord');
  assert.equal(templateNameFor({ template: 'Discord' }, { url: '', template: '' }), 'Discord');
  assert.equal(templateNameFor({ template: 'Discord' }, { url: '', body: '{"legacy":true}' }), 'Discord');
  assert.equal(templateNameFor({}, { url: '', body: '{"legacy":true}' }), 'Standard payload');
  assert.equal(templateNameFor({ template: 'Unknown' }, null), 'Standard payload');
  assert.equal(templateNameFor(undefined, undefined), 'Standard payload');
  assert.equal(normalizeTemplateName(' Discord '), 'Discord');
  assert.equal(normalizeTemplateName('Unknown'), 'Standard payload');
  assert.equal(normalizeTemplateName(7), 'Standard payload');
});
