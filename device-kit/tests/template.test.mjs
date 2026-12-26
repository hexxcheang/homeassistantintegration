// The page every device's docs page is copied from.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {assertStatus, CLOSING_SENTENCE} from './device-suite.mjs';

const template = await readFile(new URL('../docs/devices/_template.md', import.meta.url), 'utf8');
/** What a reader sees: the page without its comments. */
const visible = template.replace(/<!--[\s\S]*?-->/g, '');

test('the template closes every comment it opens', () => {
  assert.doesNotMatch(visible, /<!--|-->/);
});

test('the template has its first line, title and one unverified status', () => {
  assert.equal(template.split('\n')[0], '**Fictional example: not a real Maxsen product.**');
  assert.match(visible, /^# <model>: <name>$/m);
  assertStatus(visible, {model: '_template', fictional: true});
});

test('the template has every section of a device page, once and in order', () => {
  assert.deepEqual(visible.match(/^## .*$/gm), [
    '## What it is',
    '## Fingerprint',
    '## Upstream device',
    '## Datapoints',
    '## Not yet supported',
    '## Install on Home Assistant',
    '## Hardware checklist',
  ]);
});

test('the template takes both tables from npm run docs-table and has none of its own', () => {
  assert.equal(visible.split('<the output of npm run --silent docs-table -- --model <model>>').length, 3);
  assert.doesNotMatch(visible, /^\|/m);
});

test('the template says what a placeholder fingerprint assumes, and what to do about it', () => {
  const [, fingerprint] = visible.match(/^## Fingerprint$([\s\S]*?)^## /m);
  assert.ok(fingerprint.replaceAll('\n', ' ').includes(
    'Placeholder. Assumed to be an all-DP (TS0601) device; not confirmed. When the device is paired: put its Zigbee ' +
      'model and manufacturer name in the spec, run `npm run check-upstream -- --model <model>`, and rebuild.',
  ), fingerprint);
});

test('the template has a clock line for a device that uses the time', () => {
  const checklist = visible.split('## Hardware checklist')[1].replaceAll('\n', ' ');
  assert.match(checklist, /- \[ \] <For a spec with "timeSync" set to "1970" or "2000":> The clock/);
});

test('the template ends with the closing sentence of the checklist', () => {
  assert.ok(visible.endsWith(`\n${CLOSING_SENTENCE}\n`));
});
