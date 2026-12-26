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
import {readExport} from '../scripts/import.mjs';
import {
  assertChecklist, assertExposed, assertFilledIn, assertInherits, assertMatchesExport, assertReuse, assertStatus, assertTable,
} from './device-suite.mjs';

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

const CLOSING = 'Only a person who has done every line may change Status to verified.';
const checklist = (...lines) => `# x\n\nStatus: unverified\n\n## Hardware checklist\n\n${lines.join('\n')}\n\n${CLOSING}\n`;

test('a page needs a hardware checklist with a box and its closing sentence', () => {
  for (const box of ['- [ ] Pairs.', '- [x] Pairs.']) assertChecklist(checklist(box), spec);
  assertChecklist(checklist('- [ ] Pairs.').replaceAll('\n', '\r\n'), spec);
  assert.throws(() => assertChecklist(`# x\n\n- [ ] Pairs.\n\n${CLOSING}\n`, spec), /example-screen: the page needs a section "## Hardware checklist"/);
  assert.throws(() => assertChecklist(checklist('Pairs.'), spec), /needs at least one line that starts with "- \[ \]"/);
  assert.throws(() => assertChecklist(checklist('- [ ] Pairs.').replace(CLOSING, ''), spec), {
    message: `example-screen: the hardware checklist must end with the sentence "${CLOSING}"`,
  });
  // The sentence of another section does not count.
  const elsewhere = `${CLOSING}\n\n${checklist('- [ ] Pairs.').replace(CLOSING, '')}`;
  assert.throws(() => assertChecklist(elsewhere, spec), /must end with the sentence/);
});

test('a verified page has every box ticked', () => {
  const verified = (...lines) => checklist(...lines).replace('Status: unverified', 'Status: verified');
  assertChecklist(verified('- [x] Pairs.', '- [X] Switches.'), spec);
  assert.throws(() => assertChecklist(verified('- [x] Pairs.', '- [ ] Switches.', '- [] Dims.'), spec), {
    message: 'example-screen: the page says "Status: verified", but these boxes are not ticked:\n- [ ] Switches.\n- [] Dims.',
  });
});

test('a page keeps nothing of the template', () => {
  const real = {...spec, fictional: false};
  assertFilledIn('# MX-1: Switch\n\nUp to < 5 A and > 0 A. See <https://example.com>.\n', real);
  for (const left of ['# <model>: <name>', '- [ ] <Each sensor value\nis plausible.>', '<!--\nCopy this page\n-->', 'text -->']) {
    assert.throws(() => assertFilledIn(`# MX-1\n\n${left}\n`, real), /example-screen: the page still has the template's/);
  }
});

test('only an example begins with the line that calls it fictional', () => {
  const line = '**Fictional example: not a real Maxsen product.**';
  assertFilledIn(`${line}\n\n# x\n`, spec);
  assertFilledIn(`${line}\r\n\r\n# x\r\n`, spec);
  assert.throws(() => assertFilledIn('# x\n', spec), {message: `example-screen: the page must begin with "${line}"`});
  for (const page of [`${line}\n\n# x\n`, `# x\n\n${line}\n`, 'Fictional example: not a real product.\n']) {
    assert.throws(() => assertFilledIn(page, {...spec, fictional: false}), {
      message: 'example-screen: this is a real device. Delete the line "Fictional example" from the page.',
    });
  }
});

const EXPORT = {services: [{properties: [
  {abilityId: 2, code: 'temp_set', accessMode: 'rw', typeSpec: {type: 'value', min: 50, max: 350, scale: 1, step: 5, unit: '°C'}},
  {abilityId: 3, code: 'mode', accessMode: 'rw', typeSpec: {type: 'enum', range: ['auto', 'manual']}},
  {abilityId: 4, code: 'timer', accessMode: 'ro', typeSpec: {type: 'value', min: 0, max: 60}},
]}]};
const raw = readExport(JSON.stringify(EXPORT), 'json');
/** Compares the export with its own spec after `change` has edited that by code. */
function compare(change = () => {}) {
  const datapoints = structuredClone(raw.datapoints);
  change(Object.fromEntries(datapoints.map((dp) => [dp.code, dp])), datapoints);
  assertMatchesExport({model: 'MX-1', datapoints}, raw);
}

test('a spec that says what its export says passes, whatever the developer added', () => {
  compare();
  compare(({temp_set: dp}) => Object.assign(dp, {name: 'Setpoint', property: 'target'}));
  // The export gives no scale here, so the importer asked and the answer is the developer's.
  compare(({timer}) => { timer.scale = 1; });
});

for (const [field, code, value, message] of [
  ['id', 'temp_set', 5, 'DP 5 (temp_set) has id 5; the export says 2.'],
  ['code', 'temp_set', 'temp', 'DP 2 (temp) has code temp; the export says temp_set.'],
  ['type', 'mode', 'string', 'DP 3 (mode) has type string; the export says enum.'],
  ['access', 'mode', 'ro', 'DP 3 (mode) has access ro; the export says rw.'],
  ['min', 'temp_set', 0, 'DP 2 (temp_set) has min 0; the export says 50.'],
  ['max', 'temp_set', 400, 'DP 2 (temp_set) has max 400; the export says 350.'],
  ['scale', 'temp_set', 0, 'DP 2 (temp_set) has scale 0; the export says 1.'],
  ['step', 'temp_set', undefined, 'DP 2 (temp_set) has step none; the export says 5.'],
  ['unit', 'temp_set', '°F', 'DP 2 (temp_set) has unit °F; the export says °C.'],
  ['values', 'mode', ['manual', 'auto'], 'DP 3 (mode) has values [manual, auto]; the export says [auto, manual].'],
]) {
  test(`a ${field} other than the export's fails, unless the spec says why`, () => {
    assert.throws(() => compare((dps) => { dps[code][field] = value; }), (error) => {
      assert.ok(error.message.startsWith(`MX-1: the spec does not agree with its raw export:\n- ${message}\n`), error.message);
      assert.match(error.message, /"differsFromExport"/);
      return true;
    });
    compare((dps) => Object.assign(dps[code], {[field]: value, differsFromExport: {[field]: 'the maker says so'}}));
  });
}

test('a declared difference that is none, or that the export cannot have, fails', () => {
  const declare = (code, field) => () => compare((dps) => { dps[code].differsFromExport = {[field]: 'the maker says so'}; });
  assert.throws(declare('temp_set', 'max'), /- DP 2 \(temp_set\) says in "differsFromExport" that its max differs, and it does not\. Remove that entry\./);
  assert.throws(declare('timer', 'scale'), /that its scale differs, and the export has none\. Remove that entry\./);
});

test('a DP that only the spec or only the export has fails', () => {
  assert.throws(() => compare((byCode, dps) => { dps.pop(); }), /- DP 4 \(timer\) is in the export and not in the spec\./);
  assert.throws(
    () => compare((byCode, dps) => { dps.push({id: 9, code: 'buzzer', type: 'bool', access: 'rw'}); }),
    /- DP 9 \(buzzer\) is in the spec and not in the export\./,
  );
});

test('two DPs with their numbers swapped are both named', () => {
  assert.throws(() => compare(({temp_set: a, mode: b}) => { [a.id, b.id] = [b.id, a.id]; }), (error) => {
    assert.match(error.message, /DP 3 \(temp_set\) has id 3; the export says 2\./);
    assert.match(error.message, /DP 2 \(mode\) has id 2; the export says 3\./);
    return true;
  });
});

test('a device needs one raw export', () => {
  assert.throws(() => assertMatchesExport({model: 'MX-1', datapoints: []}, null), {
    message:
      'There is no raw export of MX-1. Add it as datapoints/raw/MX-1.json or .csv; for a spec written by hand, fill in a ' +
      'copy of templates/datapoints.csv from the product\'s DP list.',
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
