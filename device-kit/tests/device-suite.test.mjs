// The checks of deviceSuite that guard the docs page and the entities, shown to fail when they should.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import * as zhc from 'zigbee-herdsman-converters';
import {docsSection, docsTable} from '../scripts/docs-table.mjs';
import {defineTuyaDevice} from '../src/lib/define.mjs';
import {assertExposed, assertInherits, assertReuse, assertStatus, assertTable} from './device-suite.mjs';

const spec = JSON.parse(await readFile(new URL('fixtures/specs/example-screen.json', import.meta.url), 'utf8'));
const exposesOf = (s) => zhc.prepareDefinition(defineTuyaDevice(s)).exposes;
const exposes = exposesOf(spec);
const page = (status) => `**Fictional example: not a real Maxsen product.**\n\nStatus: ${status}\n`;

test('a real device may be unverified or verified', () => {
  for (const status of ['unverified', 'verified']) assertStatus(page(status), {...spec, fictional: false});
  assert.throws(() => assertStatus(page('tested'), {...spec, fictional: false}), /Status: unverified.*Status: verified/);
  assert.throws(() => assertStatus('no status', {...spec, fictional: false}), /Status: unverified/);
});

test('a fictional device can never be verified', () => {
  assertStatus(page('unverified'), spec);
  assert.throws(() => assertStatus(page('verified'), spec), {
    message: 'example-screen is fictional, so its page can never say "Status: verified". Write "Status: unverified".',
  });
});

test('every supported DP needs an entity', () => {
  assertExposed(spec, exposes);
  const without = (property) => exposes.filter((expose) => expose.property !== property);
  assert.throws(() => assertExposed(spec, without('backlight')), /DP 101 \(backlight\) has no entity/);
  assert.throws(() => assertExposed(spec, without('action')), /DP 1 \(scene_1\) has no entity/);
});

test('a cover DP needs its feature on the cover', async () => {
  const cover = JSON.parse(await readFile(new URL('fixtures/specs/example-cover.json', import.meta.url), 'utf8'));
  assertExposed(cover, exposesOf(cover));
  const stateOnly = exposesOf({...cover, datapoints: cover.datapoints.filter(({id}) => id === 1)});
  assert.throws(() => assertExposed(cover, stateOnly), /DP 2 \(percent_state\) has no entity/);
});

test('the table has one row per DP, with the entity it becomes', () => {
  const lines = docsTable(spec, exposes);
  assert.equal(lines[0], '| DP | Code | Type | Access | Home Assistant entity |');
  assert.equal(lines.length, spec.datapoints.length + 2);
  for (const row of [
    '| 1 | scene_1 | enum | ro | Device trigger `scene_1` (property `action`) |',
    '| 18 | mode_1 | enum | rw | Select `mode_l1` |',
    '| 24 | switch_1 | bool | rw | Switch `state_l1` |',
    '| 103 | name_1 | string | rw | Text `name_l1` |',
    '| 111 | icon | raw | rw | not yet supported |',
  ]) assert.ok(lines.includes(row), row);
});

test('a page whose table differs in a code, type or access fails', () => {
  const table = docsTable(spec, exposes).join('\n');
  const withTable = (text) => `# x\n\n## Datapoints\n\n${text}\n\n## Not yet supported\n`;
  assertTable(withTable(table), spec, exposes);
  for (const [from, to] of [['switch_1', 'switch_9'], ['| bool | rw |', '| value | rw |'], ['| enum | ro |', '| enum | rw |']]) {
    assert.throws(() => assertTable(withTable(table.replace(from, to)), spec, exposes), /docs-table/);
  }
  assert.throws(() => assertTable(withTable(`${table}\n| 250 | extra | bool | rw | Switch |`), spec, exposes), /docs-table/);
  assert.throws(() => assertTable('no table', spec, exposes), /docs-table/);
});

test('reuse may be any of the upstream alternatives, and nothing else', () => {
  const spec = (vendor, model) => ({model: 'example-x', reuse: {vendor, model}});
  const [one, two] = [{vendor: 'Tuya', model: 'P1', exposes: ['state']}, {vendor: 'Tuya', model: 'P3', exposes: ['power']}];
  assert.equal(assertReuse(spec('Tuya', 'P1'), one), one);
  for (const each of [one, two]) assert.equal(assertReuse(spec('Tuya', each.model), {alternatives: [one, two]}), each);
  const message = /example-x says "reuse" Nobody Nothing.*check-upstream -- --model example-x/;
  for (const found of [one, {alternatives: [one, two]}, null]) {
    assert.throws(() => assertReuse(spec('Nobody', 'Nothing'), found), message);
  }
});

test('a reuse model must keep every upstream property', () => {
  const reuse = {model: 'example-x', reuse: {vendor: 'Tuya', model: 'M8Pro'}};
  assertInherits(reuse, ['state', 'power', 'note'], ['state', 'power']);
  assert.throws(() => assertInherits(reuse, ['state'], ['state', 'power']), /example-x lacks what Tuya M8Pro exposes/);
});

test('npm run docs-table prints what a reuse model inherits, and the page must have it', async () => {
  const script = fileURLToPath(new URL('../scripts/docs-table.mjs', import.meta.url));
  const {stdout, stderr} = await promisify(execFile)(process.execPath, [script, '--model', 'example-reuse-plug']);
  assert.equal(stderr, '');
  assert.match(stdout, /^Upstream device: EIGHTREE EIGHTREE Socket\n\n\| Property \| Home Assistant entity \|\n/);
  assert.match(stdout, /^\| `state` \| Switch \|$/m);
  assert.match(stdout, /^\| `power` \| Sensor \(W\) \|$/m);

  const reuse = {model: 'example-x', reuse: {vendor: 'Tuya', model: 'M8Pro'}};
  const withLines = (text) => `# x\n\n## Upstream device\n\n${text}\n\n## Install\n`;
  const lines = docsSection(reuse, exposes).lines.join('\n');
  assertTable(withLines(lines), reuse, exposes);
  assert.throws(() => assertTable(withLines(lines.replace('M8Pro', 'M9')), reuse, exposes), /under "## Upstream device"/);
  assert.throws(() => assertTable(withLines(lines.replace(/^\| `backlight.*\n/m, '')), reuse, exposes), /docs-table/);
});

test('npm run docs-table prints the table of a built device', async () => {
  const script = fileURLToPath(new URL('../scripts/docs-table.mjs', import.meta.url));
  const run = (...args) => promisify(execFile)(process.execPath, [script, ...args]);
  const {stdout} = await run('--model', 'example-curtain');
  assert.match(stdout, /^\| DP \| Code \| Type \| Access \| Home Assistant entity \|\n/);
  assert.match(stdout, /^\| 2 \| percent_control \| value \| rw \| Cover \(`position`\) \|$/m);
  await assert.rejects(run('--model', 'nothing'), {code: 1, stderr: /npm run build/});
  await assert.rejects(run(), {code: 1, stderr: /--model/});

  const root = await mkdtemp(join(tmpdir(), 'maxsen-table-'));
  try {
    await cp(new URL('../datapoints', import.meta.url), join(root, 'datapoints'), {recursive: true});
    await assert.rejects(run('--model', 'example-curtain', '--root', root), {
      code: 1,
      stderr:
        'Cannot load converters/example-curtain.mjs. Run npm run build first. ' +
        "If the build has just run, run the device's test to see why.\n",
    });
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
