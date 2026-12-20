// Body templates for the Sidetone webhook extension. To add a template:
// 1. Add an object to WEBHOOK_TEMPLATES with a unique name, a short label, a
//    compact body example (description) and a build(signal) function that
//    returns the JSON payload.
// 2. Add the exact name, label and description at the same index in
//    sidetone-extension.json (both settings and soundSettings): enum,
//    enumLabels and enumDescriptions stay index-aligned.
// 3. Update README.md and the tests. `npm test` checks the list, labels,
//    examples and manifest agree.

export const DEFAULT_TEMPLATE_NAME = 'Standard payload';

export const WEBHOOK_TEMPLATES = [
  {
    name: 'Standard payload',
    label: 'Standard (name, tags, volume, time)',
    description:
      'Example body: {"type":"sound.play","soundId":"<id>","name":"<sound name>","tags":["<tag>"],"volume":0.8,"source":"deck","timestamp":1766172000000}',
    build: (signal) => signal,
  },
  {
    name: 'Discord',
    label: 'Discord (message with sound name)',
    description: 'Example body: {"content":"<sound name>"}',
    build: (signal) => ({ content: signal.name }),
  },
  {
    name: 'Discord embed',
    label: 'Discord embed (colored embed)',
    description:
      'Example body: {"embeds":[{"description":"<sound name>","color":5793266}]}',
    build: (signal) => ({ embeds: [{ description: signal.name, color: 5793266 }] }),
  },
  {
    name: 'Simple',
    label: 'Simple (name, volume, time)',
    description:
      'Example body: {"name":"<sound name>","volume":0.8,"timestamp":1766172000000}',
    build: (signal) => ({
      name: signal.name,
      volume: signal.volume,
      timestamp: signal.timestamp,
    }),
  },
  {
    name: 'Telegram',
    label: 'Telegram (message text)',
    description: 'Example body: {"text":"<sound name>"}',
    build: (signal) => ({ text: signal.name }),
  },
  {
    name: 'Slack',
    label: 'Slack (message text)',
    description: 'Example body: {"text":"<sound name>"}',
    build: (signal) => ({ text: signal.name }),
  },
];

export const TEMPLATE_NAMES = WEBHOOK_TEMPLATES.map((template) => template.name);
export const TEMPLATE_LABELS = WEBHOOK_TEMPLATES.map((template) => template.label);
export const TEMPLATE_DESCRIPTIONS = WEBHOOK_TEMPLATES.map((template) => template.description);

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Accept only a known template name; anything else falls back to Standard payload. */
export function normalizeTemplateName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return TEMPLATE_NAMES.includes(name) ? name : DEFAULT_TEMPLATE_NAME;
}

/**
 * Pick the template for a request. A saved per-sound choice wins. Old choices
 * without a template (from version 0.1.0) and Test signals use the global
 * template setting, which itself defaults to Standard payload.
 */
export function templateNameFor(settings, choice) {
  const raw = isRecord(choice) ? choice.template : undefined;
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (name) return name;
  return normalizeTemplateName(isRecord(settings) ? settings.template : undefined);
}

/** Build the JSON payload for one template name. */
export function buildTemplatePayload(name, signal) {
  const template = WEBHOOK_TEMPLATES.find((entry) => entry.name === name);
  if (!template) {
    throw new Error(
      `Unknown webhook template "${String(name)}". Choose one of: ${TEMPLATE_NAMES.join(', ')}.`,
    );
  }
  return template.build(signal);
}
