import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ACCESS, LABEL_ENCODINGS, ROLES, SpecError, TYPES, validateSpec} from '../src/lib/spec.mjs';
import {UNUSABLE} from './fixtures/unusable-datapoints.mjs';

const example = () => ({
  schema: 1,
  model: 'example-sw4-lcd',
  name: 'Example 4-gang screen switch',
  fictional: true,
  tuyaProductId: null,
  zigbeeModel: 'TS0601',
  manufacturerNames: ['_TZE200_maxsenex1'],
  fingerprintPlaceholder: false,
  datapoints: [
    {id: 24, code: 'switch_1', name: 'Switch 1', type: 'bool', access: 'rw', role: 'switch', gang: 1},
    {id: 103, code: 'name_1', name: 'Name 1', type: 'string', access: 'rw', role: 'label', gang: 1,
      encoding: 'utf8-hex4', maxLength: 12, maxUnit: 'bytes'},
    {id: 19, code: 'cur_power', name: 'Power', type: 'value', access: 'ro', role: 'power',
      min: 0, max: 50000, scale: 1, unit: 'W'},
    {id: 37, code: 'indicator', name: 'Indicator', type: 'enum', access: 'rw', values: ['status', 'position', 'off']},
  ],
});

/** The problems of the example after `change` has spoiled it. */
function problemsOf(change) {
  const spec = example();
  change(spec, spec.datapoints);
  try {
    validateSpec(spec);
  } catch (error) {
    assert.ok(error instanceof SpecError, error.stack);
    return error.problems;
  }
  assert.fail('The spec was accepted.');
}

function assertProblem(change, text) {
  const problems = problemsOf(change);
  assert.ok(problems.some((p) => p.includes(text)), `No problem says "${text}":\n${problems.join('\n')}`);
}

const extra = (fields) => (spec, dps) =>
  dps.push({id: 101, code: 'extra', name: 'Extra', type: 'bool', access: 'rw', ...fields});

test('the example spec validates and is returned', () => {
  const spec = example();
  assert.equal(validateSpec(spec), spec);
});

test('the allowed values are exported', () => {
  assert.deepEqual(TYPES, ['bool', 'value', 'enum', 'string', 'raw', 'bitmap']);
  assert.deepEqual(ACCESS, ['ro', 'wo', 'rw']);
  assert.deepEqual(LABEL_ENCODINGS, ['utf8-hex4', 'utf8', 'utf8-raw']);
  assert.deepEqual(ROLES, ['switch', 'label', 'scene_label', 'scene', 'backlight', 'power', 'current', 'voltage',
    'energy', 'cover_control', 'cover_position', 'icon']);
});

test('something that is not an object is refused', () => {
  for (const value of [null, 3, 'x', []]) assert.throws(() => validateSpec(value), SpecError);
});

const faults = [
  ['a repeated id', (s, d) => (d[1].id = 24), 'DP id 24 is used twice'],
  ['a repeated code', (s, d) => (d[1].code = 'switch_1'), "code 'switch_1' is used twice"],
  ['an unknown type', (s, d) => (d[0].type = 'boolean'),
    "DP 24 has type 'boolean'; use one of bool, value, enum, string, raw, bitmap"],
  ['a missing id', (s, d) => delete d[0].id, "(switch_1) has no id"],
  ['an id out of range', (s, d) => (d[0].id = 256), 'from 1 to 255'],
  ['an unknown access', (s, d) => (d[0].access = 'wr'), "DP 24 has access 'wr'"],
  ['an unknown role', (s, d) => (d[0].role = 'fan'), "DP 24 has role 'fan'"],
  ['a role named like an object method', (s, d) => (d[0].role = 'toString'), "DP 24 has role 'toString'"],
  ['a label without an encoding', (s, d) => delete d[1].encoding, 'DP 103 is a label and needs encoding'],
  ['a label without a gang', (s, d) => delete d[1].gang, 'DP 103 has role label and needs a gang'],
  ['a scene without a gang', extra({role: 'scene'}), 'DP 101 has role scene and needs a gang'],
  ['a gang on a role that has none', (s, d) => (d[2].gang = 2), 'DP 19 has role power, which takes no gang'],
  ['a gang of zero', (s, d) => (d[0].gang = 0), 'DP 24 has gang'],
  ['a gang without a property', extra({gang: 2}), 'DP 101 has a gang and no role, so it needs a property'],
  ['two backlights', (s, d) => d.push(
    {id: 101, code: 'a', name: 'A', type: 'bool', access: 'rw', role: 'backlight'},
    {id: 102, code: 'b', name: 'B', type: 'bool', access: 'rw', role: 'backlight'},
  ), 'role backlight is used by DP 101 and DP 102'],
  ['two writable cover positions', (s, d) => d.push(
    {id: 101, code: 'a', name: 'A', type: 'value', min: 0, max: 100, scale: 0, unit: '%', access: 'rw', role: 'cover_position'},
    {id: 102, code: 'b', name: 'B', type: 'value', min: 0, max: 100, scale: 0, unit: '%', access: 'wo', role: 'cover_position'},
  ), 'role cover_position is used by DP 101 and DP 102'],
  ['the same property twice', (s, d) => d.push(
    {id: 101, code: 'a', name: 'A', type: 'bool', access: 'rw', property: 'mode'},
    {id: 102, code: 'b', name: 'B', type: 'bool', access: 'rw', property: 'mode'},
  ), "DP 101 and DP 102 would both be the property 'mode'"],
  ['maxLength 0', (s, d) => (d[1].maxLength = 0), 'DP 103 needs maxLength'],
  ['an unknown maxUnit', (s, d) => (d[1].maxUnit = 'words'), 'DP 103 needs maxUnit'],
  ['a label in the wrong type', (s, d) => (d[1].encoding = 'utf8-raw'), 'needs a DP of type raw'],
  ['a value without limits', (s, d) => delete d[2].min, 'DP 19 is a value and needs min'],
  ['a scale that is not a whole number', (s, d) => (d[2].scale = 0.1), 'DP 19 is a value and needs scale'],
  ['a step of zero', (s, d) => (d[2].step = 0), "DP 19 has step '0'; use a whole number from 1, or remove it."],
  ['a step that is not a whole number', (s, d) => (d[2].step = 0.5), "DP 19 has step '0.5'"],
  ['a difference without a reason', (s, d) => (d[2].differsFromExport = {max: ' '}),
    'DP 19 has "differsFromExport" without a reason for max. Say in a sentence why it differs.'],
  ['a difference in a field that is not compared', (s, d) => (d[2].differsFromExport = {name: 'nicer'}),
    `DP 19 has "differsFromExport" for 'name'; use one of id, code, type, access, min, max, scale, step, unit, values.`],
  ['an empty list of differences', (s, d) => (d[2].differsFromExport = {}),
    'DP 19 has a "differsFromExport" that is not {"<field>": "<reason>"}. Correct it, or remove it.'],
  ['differences that are no object', (s, d) => (d[2].differsFromExport = 'max'), 'that is not {"<field>": "<reason>"}'],
  ['an enum without values', (s, d) => delete d[3].values, 'DP 37 is an enum and needs values'],
  ['a model name with a space', (s) => (s.model = 'example sw4'), "model name 'example sw4'"],
  ['a fictional spec with a real-looking name', (s) => (s.manufacturerNames = ['_TZE200_abcd1234']),
    'must start with _TZE200_maxsenex'],
  ['a placeholder name not marked as one', (s) => {
    s.fictional = false;
    s.manufacturerNames = ['_TZE200_placeholder'];
  }, 'fingerprintPlaceholder'],
  ['no datapoints', (s) => (s.datapoints = []), 'no datapoints'],
  ['an unknown timeSync', (s) => (s.timeSync = 1970), 'Set "timeSync" to "1970", "2000" or "off", or remove it.'],
  ['a manufacturer name with a space', (s) => (s.manufacturerNames = ['_TZE200_maxsenex1 ']),
    'The manufacturer name "_TZE200_maxsenex1 " has a space in it. Write it exactly as Zigbee2MQTT shows it.'],
  ['a Zigbee model with a space', (s) => (s.zigbeeModel = 'TS 0601'),
    'The Zigbee model "TS 0601" has a space in it. Write it exactly as Zigbee2MQTT shows it.'],
  ['the wrong schema number', (s) => (s.schema = 2), 'schema'],
];

for (const [title, change, text] of faults) {
  test(`refuses ${title}`, () => assertProblem(change, text));
}

test('timeSync is one of three words, or absent', () => {
  for (const timeSync of ['1970', '2000', 'off']) assert.equal(validateSpec({...example(), timeSync}).timeSync, timeSync);
});

test('a DP may say why it differs from its export', () => {
  const spec = example();
  spec.datapoints[2].differsFromExport = {max: 'the meter stops at 5000 W', unit: 'the export has a typing error'};
  assert.equal(validateSpec(spec), spec);
});

test('several DPs may be icons, one for each gang', () => {
  const spec = example();
  for (const id of [111, 112]) spec.datapoints.push({id, code: `icon_${id}`, name: 'Icon', type: 'raw', access: 'rw', role: 'icon'});
  assert.equal(validateSpec(spec), spec);
});

const reuseExample = () => ({
  ...example(),
  datapoints: undefined,
  zigbeeModel: 'TS011F',
  manufacturerNames: ['_TZ3000_abcd1234'],
  reuse: {vendor: 'Tuya', model: 'TS011F_plug_1'},
});

test('a spec with reuse needs no datapoints and may carry the upstream name, though fictional', () => {
  const spec = reuseExample();
  assert.equal(validateSpec(spec), spec);
});

test('datapoints left in a spec with reuse are still checked', () => {
  assert.throws(() => validateSpec({...reuseExample(), datapoints: []}), /There are no datapoints/);
});

test('reuse must name a vendor and a model', () => {
  for (const reuse of [null, true, 'Tuya', {}, {vendor: 'Tuya'}, {vendor: 'Tuya', model: ' '}]) {
    assert.throws(() => validateSpec({...reuseExample(), reuse}), /Set "reuse" to \{"vendor": …, "model": …\}/);
  }
});

test('reports every fault at once', () => {
  const problems = problemsOf((s, d) => {
    s.model = 'example sw4';
    d[0].type = 'boolean';
    d[1].maxLength = 0;
  });
  assert.equal(problems.length, 3, problems.join('\n'));
});

test('a cover may take its target on one DP and report on another', () => {
  const spec = example();
  spec.datapoints.push(
    {id: 101, code: 'percent_control', name: 'Target', type: 'value', min: 0, max: 100, scale: 0, unit: '%', access: 'rw', role: 'cover_position'},
    {id: 102, code: 'percent_state', name: 'Position', type: 'value', min: 0, max: 100, scale: 0, unit: '%', access: 'ro', role: 'cover_position'},
  );
  validateSpec(spec);
});

test('one gang may repeat a role another gang has, and a one-gang switch needs no gang', () => {
  const spec = example();
  spec.datapoints.push({id: 25, code: 'switch_2', name: 'Switch 2', type: 'bool', access: 'rw', role: 'switch', gang: 2});
  validateSpec(spec);
  delete spec.datapoints[0].gang;
  validateSpec(spec);
});

for (const {what, datapoints, problem} of UNUSABLE) {
  test(`refuses ${what}`, () => {
    assert.deepEqual(problemsOf((spec) => { spec.datapoints = datapoints; }), [problem]);
  });
}

test('lists these problems together with the others', () => {
  const problems = problemsOf((spec) => {
    spec.name = '';
    spec.datapoints = [...UNUSABLE[0].datapoints, ...UNUSABLE[1].datapoints, ...UNUSABLE[3].datapoints];
  });
  assert.equal(problems.length, 4, problems.join('\n'));
});

test('a raw DP becomes no property, so its code can be anything', () => {
  const spec = example();
  spec.datapoints.push(
    {id: 101, code: 'reset', name: 'Reset', type: 'raw', access: 'rw'},
    {id: 102, code: 'power', name: 'Power', type: 'bitmap', access: 'ro'},
  );
  assert.equal(validateSpec(spec), spec);
});

test('openQuestions is a list of sentences, or absent', async () => {
  const {readFile} = await import('node:fs/promises');
  const spec = JSON.parse(await readFile(new URL('fixtures/specs/example-meter.json', import.meta.url), 'utf8'));
  for (const openQuestions of [[], ['What is DP 1?']]) validateSpec({...spec, openQuestions});
  for (const openQuestions of ['What?', [''], [1], null]) {
    assert.throws(() => validateSpec({...spec, openQuestions}), /openQuestions/);
  }
});
