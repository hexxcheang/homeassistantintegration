import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {importExport, importFile} from '../scripts/import.mjs';
import {SpecError, validateSpec} from '../src/lib/spec.mjs';
import {UNUSABLE} from './fixtures/unusable-datapoints.mjs';

const fixture = (name) => fileURLToPath(new URL(`fixtures/exports/${name}`, import.meta.url));
const text = (name) => readFile(fixture(name), 'utf8');
const CLI = fileURLToPath(new URL('../scripts/import.mjs', import.meta.url));

const folders = [];
async function kitRoot() {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-import-'));
  folders.push(root);
  return root;
}
after(() => Promise.all(folders.map((folder) => rm(folder, {recursive: true, force: true}))));

const filesIn = async (root) => (await readdir(root, {recursive: true})).sort();

function problemsFrom(source, kind = 'json') {
  try {
    importExport(source, kind);
  } catch (error) {
    assert.ok(error instanceof SpecError, error.stack);
    return error.problems.join('\n');
  }
  assert.fail('The export was accepted.');
}

const TIME_QUESTION =
  'Does the device show or use the time (a clock, a schedule)? If so set "timeSync" to "1970" (as upstream M8Pro) or ' +
  '"2000"; which one is right shows on the device, so the hardware checklist must check the clock. If not, set "timeSync": "off".';

const FOUR = [
  {id: 19, code: 'cur_power', name: 'cur_power', type: 'value', access: 'ro', min: 0, max: 50000, scale: 1, step: 1, unit: 'W'},
  {id: 24, code: 'switch_1', name: 'switch_1', type: 'bool', access: 'rw'},
  {id: 37, code: 'indicator', name: 'indicator', type: 'enum', access: 'rw', values: ['status', 'position', 'off']},
  {id: 103, code: 'name_1', name: 'name_1', type: 'string', access: 'rw'},
];
const HEADER = 'id,code,name,type,access,min,max,scale,step,unit,values,role,gang,property,encoding,maxLength,maxUnit';
const csv = (...rows) => [HEADER, ...rows, ''].join('\n');
const scaleQuestion = (dp) => `${dp} has no scale in the export: is its value shifted by any decimal places?`;
const LABEL_FIELDS =
  '"encoding" (utf8-hex4 | utf8 for a string DP, utf8-raw for a raw DP), "maxLength" (a whole number from 1), ' +
  '"maxUnit" (bytes | chars). "label" is the text the screen shows for a gang\'s switch; "scene_label" is the text it ' +
  "shows for that gang's scene button, on devices that have scene buttons";
const labelQuestion = (maxlen) =>
  `DP 103 (name_1) looks like a screen label: if so set "role": "label" or "scene_label", "gang": 1, ${LABEL_FIELDS}.` +
  (maxlen ? ` The export says maxlen ${maxlen}.` : '');
const POWER_QUESTION = 'DP 19 (cur_power) looks like the power reading: if so set "role": "power".';
const SWITCH_QUESTION =
  'DP 24 (switch_1) looks like the switch of gang 1: if so set "role": "switch", "gang": 1. ' +
  'A device with only one switch needs no "gang".';
const fourQuestions = (maxlen) => [POWER_QUESTION, SWITCH_QUESTION, labelQuestion(maxlen)];

for (const [name, kind, maxlen] of [['things-model.json', 'json', 255], ['device-specification.json', 'json', 255], ['template.csv', 'csv']]) {
  test(`imports ${name} and asks about roles instead of giving them`, async () => {
    const {datapoints, questions} = importExport(await text(name), kind);
    assert.deepEqual(datapoints, FOUR);
    assert.deepEqual(questions, fourQuestions(maxlen));
  });
}

test('reads the data model as the API returns it, a string under result.model', async () => {
  const response = JSON.stringify({result: {model: await text('things-model.json')}, success: true});
  assert.deepEqual(importExport(response, 'json').datapoints, FOUR);
});

test("maps Tuya's write-only 'wr' and a command-only function to wo", () => {
  const model = {services: [{properties: [{abilityId: 1, code: 'go', accessMode: 'wr', typeSpec: {type: 'bool'}}]}]};
  assert.equal(importExport(JSON.stringify(model), 'json').datapoints[0].access, 'wo');
  const spec = {functions: [{dpId: 1, code: 'go', type: 'Boolean', values: '{}'}], status: []};
  assert.equal(importExport(JSON.stringify(spec), 'json').datapoints[0].access, 'wo');
});

test('maps both spellings of every type', () => {
  const names = ['Boolean', 'bool', 'Integer', 'value', 'Enum', 'enum', 'String', 'string', 'Raw', 'raw', 'Bitmap', 'bitmap'];
  const values = JSON.stringify({min: 0, max: 1, range: ['a']});
  const functions = names.map((type, i) => ({dp_id: i + 1, code: `c${i}`, type, values}));
  const {datapoints} = importExport(JSON.stringify({functions}), 'json');
  assert.deepEqual(datapoints.map((dp) => dp.type),
    ['bool', 'bool', 'value', 'value', 'enum', 'enum', 'string', 'string', 'raw', 'raw', 'bitmap', 'bitmap']);
});

test('says which data model actions and events it leaves out', () => {
  const model = {services: [{
    properties: [{abilityId: 1, code: 'go', accessMode: 'rw', typeSpec: {type: 'bool'}}],
    events: [{abilityId: 9, code: 'rang'}],
  }]};
  assert.match(importExport(JSON.stringify(model), 'json').questions.join('\n'), /rang/);
});

test('the CSV reader takes quoted text, a BOM and Windows line ends, and carries roles', () => {
  const row = '103,name_1,"Name, ""left""",string,rw,,,,,,,label,1,,utf8,12,chars';
  const {datapoints, questions} = importExport(`\uFEFF${HEADER}\r\n${row}\r\n,,,,,,,,,,,,,,,,\r\n`, 'csv');
  assert.deepEqual(questions, []);
  assert.deepEqual(datapoints, [{id: 103, code: 'name_1', name: 'Name, "left"', type: 'string', access: 'rw',
    role: 'label', gang: 1, encoding: 'utf8', maxLength: 12, maxUnit: 'chars'}]);
});

test('the blank template has the header the reader expects and no rows', async () => {
  const template = await readFile(new URL('../templates/datapoints.csv', import.meta.url), 'utf8');
  assert.equal(template.trim(), HEADER);
  assert.equal((await text('template.csv')).split('\n')[0], HEADER);
  assert.match(problemsFrom(template, 'csv'), /no datapoints/);
});

test('asks about a missing scale in a data model', () => {
  const typeSpec = {type: 'value', min: 0, max: 10};
  const model = {services: [{properties: [{abilityId: 19, code: 'cur_power', accessMode: 'ro', typeSpec}]}]};
  const {datapoints, questions} = importExport(JSON.stringify(model), 'json');
  assert.equal(datapoints[0].scale, 0);
  assert.deepEqual(questions, [scaleQuestion('DP 19 (cur_power)'), POWER_QUESTION]);
});

test('asks about a missing scale in a device specification', () => {
  const values = JSON.stringify({min: 0, max: 10, unit: 'W'});
  const spec = {status: [{dp_id: 19, code: 'cur_power', type: 'Integer', values}]};
  const {datapoints, questions} = importExport(JSON.stringify(spec), 'json');
  assert.equal(datapoints[0].scale, 0);
  assert.deepEqual(questions, [scaleQuestion('DP 19 (cur_power)'), POWER_QUESTION]);
});

test('asks about a blank scale and a blank unit in the CSV', () => {
  const {datapoints, questions} = importExport(csv('19,cur_power,,value,ro,0,10,,,,,,,,,,'), 'csv');
  assert.equal(datapoints[0].scale, 0);
  assert.equal(datapoints[0].unit, '');
  assert.deepEqual(questions, [
    scaleQuestion('DP 19 (cur_power)'),
    'DP 19 (cur_power) has no unit in the export: which unit is it, or does it have none?',
    POWER_QUESTION,
  ]);
});

test('a role-less DP with a gang and a property comes in by CSV', () => {
  const {datapoints} = importExport(csv('5,mode_2,,enum,rw,,,,,,a|b,,2,mode,,,'), 'csv');
  assert.deepEqual(datapoints, [
    {id: 5, code: 'mode_2', name: 'mode_2', type: 'enum', access: 'rw', values: ['a', 'b'], gang: 2, property: 'mode'},
  ]);
});

test('an inch mark inside an unquoted cell is only a character', () => {
  const rows = ['1,one,3" screen,bool,rw,,,,,,,,,,,,', '2,two,4" screen,bool,rw,,,,,,,,,,,,'];
  const {datapoints} = importExport(csv(...rows), 'csv');
  assert.deepEqual(datapoints.map((dp) => dp.name), ['3" screen', '4" screen']);
});

test('reports a quoted cell that is never closed', () => {
  const rows = ['1,one,,bool,rw,,,,,,,,,,,,', '2,two,"Two,bool,rw,,,,,,,,,,,', '3,three,,bool,rw,,,,,,,,,,,,'];
  assert.match(problemsFrom(csv(...rows), 'csv'), /quoted cell on row 3 of the CSV is never closed/);
});

test('refuses a specification whose functions or status is not a list', () => {
  for (const source of ['{"functions": null, "status": []}', '{"functions": [], "status": {}}']) {
    assert.match(problemsFrom(source), /not a shape this importer knows/);
  }
});

const THREE_SHAPES = [/things data model/, /device specification/, /templates\/datapoints\.csv/];

test('refuses an unknown shape, broken JSON and an unknown CSV header, listing the three it reads', async () => {
  for (const [source, kind] of [[await text('unknown-shape.json'), 'json'], ['{', 'json'], ['a,b\n1,2', 'csv']]) {
    const problems = problemsFrom(source, kind);
    for (const shape of THREE_SHAPES) assert.match(problems, shape);
  }
});

test('names every problem of a bad export at once', async () => {
  const problems = problemsFrom(await text('bad-datapoints.json'));
  assert.match(problems, /DP id 24 is used twice/);
  assert.match(problems, /DP 25 has type 'Json'/);
  assert.match(problems, /code 'switch_1' is used twice/);
  assert.match(problems, /\(no_id\) has no id/);
});

test('says what to export instead when no entry has a DP id', () => {
  const spec = {functions: [{code: 'go', type: 'Boolean', values: '{}'}], status: []};
  assert.match(problemsFrom(JSON.stringify(spec)), /v1\.1/);
});

for (const name of ['unknown-shape.json', 'bad-datapoints.json']) {
  test(`writes no file when the import of ${name} fails`, async () => {
    const root = await kitRoot();
    await assert.rejects(importFile(fixture(name), {model: 'demo', root}), SpecError);
    assert.deepEqual(await filesIn(root), []);
  });
}

test('writes a valid spec and a copy of the raw export', async () => {
  const root = await kitRoot();
  const {questions} = await importFile(fixture('things-model.json'), {
    model: 'demo', name: 'Demo switch', zigbeeModel: 'TS0601', manufacturers: ['_TZE200_abc'], root,
  });
  const spec = validateSpec(JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8')));
  assert.equal(spec.name, 'Demo switch');
  assert.equal(spec.fictional, false);
  assert.equal(spec.fingerprintPlaceholder, false);
  assert.deepEqual(spec.manufacturerNames, ['_TZE200_abc']);
  assert.deepEqual(spec.datapoints, FOUR);
  assert.equal(await readFile(join(root, 'datapoints', 'raw', 'demo.json'), 'utf8'), await text('things-model.json'));
  assert.deepEqual(questions, [...fourQuestions(255), TIME_QUESTION]);
});

const NOT_ALL_DP = (zigbeeModel) =>
  `The Zigbee model ${zigbeeModel} is not TS0601. This kit defines only devices whose every feature is a Tuya DP. ` +
  'Check upstream with npm run check-upstream -- --model demo; if the device is not supported there, report it for ' +
  'manual handling and do not build it.';

test('a Zigbee model other than TS0601 is an open question, with or without a manufacturer name', async () => {
  for (const manufacturers of [[], ['_TZ3000_abc']]) {
    const root = await kitRoot();
    const file = join(root, 'export.json');
    await writeFile(file, model([1, 'child_lock']));
    const {questions} = await importFile(file, {model: 'demo', zigbeeModel: 'TS011F', manufacturers, root});
    const spec = JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8'));
    assert.deepEqual(spec.openQuestions, [NOT_ALL_DP('TS011F')]);
    assert.equal(questions[0], NOT_ALL_DP('TS011F'));
  }
});

test('the question about the Zigbee model stays, goes and comes back with the model itself', async () => {
  const root = await kitRoot();
  const file = join(root, 'export.json');
  const specFile = join(root, 'datapoints', 'demo.json');
  await writeFile(file, model([1, 'child_lock']));
  const again = async (options = {}) => {
    await importFile(file, {model: 'demo', root, force: true, ...options});
    return JSON.parse(await readFile(specFile, 'utf8'));
  };
  const edit = (spec) => writeFile(specFile, JSON.stringify(spec));

  assert.deepEqual((await again({zigbeeModel: 'TS011F'})).openQuestions, [NOT_ALL_DP('TS011F')]);
  const {openQuestions, ...answered} = await again();
  assert.deepEqual(openQuestions, [NOT_ALL_DP('TS011F')]);
  await edit(answered);
  assert.equal((await again()).openQuestions, undefined);
  assert.deepEqual((await again({zigbeeModel: 'TS0001'})).openQuestions, [NOT_ALL_DP('TS0001')]);
  const corrected = await again({zigbeeModel: 'TS0601'});
  // An all-DP device after all, so the time is asked about now.
  assert.deepEqual(corrected.openQuestions, [TIME_QUESTION]);
  await edit({...corrected, openQuestions: undefined, reuse: {vendor: 'Tuya', model: 'TS0001'}});
  assert.equal((await again({zigbeeModel: 'TS0001'})).openQuestions, undefined);
});

test('an example- model is marked fictional', async () => {
  const root = await kitRoot();
  await importFile(fixture('template.csv'), {
    model: 'example-demo', zigbeeModel: 'TS0601', manufacturers: ['_TZE200_maxsenex9'], root,
  });
  assert.equal(JSON.parse(await readFile(join(root, 'datapoints', 'example-demo.json'), 'utf8')).fictional, true);
});

test('without a Zigbee model the fingerprint is a placeholder and it asks', async () => {
  for (const manufacturers of [[], ['_TZE200_abc']]) {
    const root = await kitRoot();
    const {questions} = await importFile(fixture('template.csv'), {model: 'demo', manufacturers, root});
    const spec = JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8'));
    assert.equal(spec.fingerprintPlaceholder, true);
    assert.deepEqual(spec.manufacturerNames, manufacturers.length ? manufacturers : ['_TZE200_placeholder']);
    assert.match(questions.join('\n'), /zigbeeModel/);
  }
});

const UNTIL = 'Until both are known, do not expect the converter to match the real device.';

test('the fingerprint question says what is a placeholder and what is an assumption', async () => {
  const ask = async (options) => {
    const {questions} = await importFile(fixture('template.csv'), {model: 'demo', root: await kitRoot(), ...options});
    return questions.at(-1);
  };
  const start = 'What are the zigbeeModel and manufacturerName of demo? Zigbee2MQTT shows both when the device joins.';
  const name = 'The manufacturer name _TZE200_placeholder in the spec is a placeholder.';
  const zigbeeModel = 'The Zigbee model TS0601 in the spec is an assumption: that every feature of the device is a Tuya DP.';
  assert.equal(await ask({}), `${start} ${name} ${zigbeeModel} ${UNTIL}`);
  assert.equal(await ask({manufacturers: ['_TZE200_abc']}), `${start} ${zigbeeModel} ${UNTIL}`);
  assert.equal(await ask({zigbeeModel: 'TS0601'}), `${start} ${name} ${UNTIL}`);
});

test('does not overwrite a spec without force', async () => {
  const root = await kitRoot();
  const file = join(root, 'datapoints', 'demo.json');
  await importFile(fixture('template.csv'), {model: 'demo', root});
  const first = await readFile(file, 'utf8');
  await assert.rejects(importFile(fixture('things-model.json'), {model: 'demo', name: 'New', root}), /--force/);
  assert.equal(await readFile(file, 'utf8'), first);
  assert.deepEqual(await filesIn(root), ['datapoints', 'datapoints/demo.json', 'datapoints/raw', 'datapoints/raw/demo.csv',
    'src', 'src/devices', 'src/devices/demo.mjs'].map((path) => join(...path.split('/'))));
  await importFile(fixture('things-model.json'), {model: 'demo', name: 'New', root, force: true});
  assert.equal(JSON.parse(await readFile(file, 'utf8')).name, 'New');
});

test('a model name cannot lead outside the datapoints folder', async () => {
  const root = await kitRoot();
  await assert.rejects(importFile(fixture('template.csv'), {model: '../demo', root}), SpecError);
  assert.deepEqual(await filesIn(root), []);
});

/** A data model export of [id, code, type, more] rows, with no scale or unit left open. */
const model = (...rows) =>
  JSON.stringify({services: [{properties: rows.map(([abilityId, code, type = 'bool', more = {}]) => ({
    abilityId, code, accessMode: 'rw', typeSpec: {type, ...(type === 'value' && {min: 0, max: 100, scale: 0, unit: ''}), ...more},
  }))}]});

const ROLE_FIELDS = ['role', 'gang', 'property', 'encoding', 'maxLength', 'maxUnit'];

// [what, rows, question]
const PATTERNS = [
  ['a switch without a number', [[1, 'Switch']],
    'DP 1 (Switch) looks like a switch for the whole device: if so set "role": "switch" with no gang.'],
  ['a scene button', [[1, 'SCENE_2', 'enum', {range: ['press']}]],
    'DP 1 (SCENE_2) looks like the scene button of gang 2: if so set "role": "scene", "gang": 2.'],
  ['a backlight', [[101, 'backlight_switch']], 'DP 101 (backlight_switch) looks like the backlight: if so set "role": "backlight".'],
  ['a current', [[18, 'cur_current', 'value']], 'DP 18 (cur_current) looks like the current reading: if so set "role": "current".'],
  ['a voltage', [[20, 'CUR_VOLTAGE', 'value']], 'DP 20 (CUR_VOLTAGE) looks like the voltage reading: if so set "role": "voltage".'],
  ['an energy', [[17, 'add_ele', 'value']], 'DP 17 (add_ele) looks like the energy reading: if so set "role": "energy".'],
  ['a cover control', [[1, 'control', 'enum', {range: ['open', 'stop', 'close']}]],
    'DP 1 (control) looks like the open, stop and close of a cover: if so set "role": "cover_control".'],
  ['a cover control in capitals', [[1, 'control', 'enum', {range: ['OPEN', 'STOP', 'CLOSE']}]],
    'DP 1 (control) looks like the open, stop and close of a cover: if so set "role": "cover_control", write those three ' +
    '"values" in small letters, and add "differsFromExport": {"values": "in small letters, as the kit needs them"}.'],
  ['a cover target', [[2, 'percent_control', 'value']],
    'DP 2 (percent_control) looks like a cover position: if so set "role": "cover_position".'],
  ['a raw label without a number', [[9, 'devname', 'raw']],
    `DP 9 (devname) looks like a screen label: if so set "role": "label" or "scene_label", "gang" (a whole number from 1), ${LABEL_FIELDS}.`],
];

for (const [what, rows, question] of PATTERNS) {
  test(`asks about ${what} and assigns nothing`, () => {
    const {datapoints, questions} = importExport(model(...rows), 'json');
    assert.deepEqual(questions, [question]);
    for (const field of ROLE_FIELDS) assert.equal(datapoints[0][field], undefined, field);
  });
}

test('asks about a DP that looks like an icon, and about several together', () => {
  const end = 'icons are not supported yet.';
  assert.deepEqual(importExport(model([111, 'icon_1', 'raw'], [5, 'icon_name_1', 'string']), 'json').questions, [
    `DP 5 (icon_name_1) looks like a screen label: if so set "role": "label" or "scene_label", "gang": 1, ${LABEL_FIELDS}.`,
    `DP 111 (icon_1) looks like an icon: set "role": "icon" to record it, with no "gang"; ${end}`,
  ]);
  assert.deepEqual(importExport(model([111, 'icon_1', 'raw'], [112, 'icon_2', 'raw']), 'json').questions, [
    `DPs 111-112 (icon_1, icon_2) look like icons: set "role": "icon" on each to record them, with no "gang"; ${end}`,
  ]);
});

test('says what becomes of every DP it asks nothing about', () => {
  const said = (rows) => importExport(csv(...rows), 'csv').outcomes;
  assert.deepEqual(said([
    '1,switch_1,,bool,rw,,,,,,,,,,,,',
    '2,child_lock,,bool,rw,,,,,,,,,,,,',
    '3,door,,bool,ro,,,,,,,,,,,,',
    '4,timer,,value,rw,0,10,0,,s,,,,,,,',
    '5,temp_current,,value,ro,-200,600,1,,°C,,,,,,,',
    '6,indicator,,enum,rw,,,,,,a|b,,,,,,',
    '7,phase,,enum,ro,,,,,,a|b,,,,,,',
    '8,find,,enum,wo,,,,,,go,,,,,,',
    '9,note,,string,rw,,,,,,,,,,,,',
    '10,serial,,string,ro,,,,,,,,,,,,',
    '11,fault,,bitmap,ro,,,,,,,,,,,,',
    '12,mode_1,,enum,rw,,,,,,a|b,,1,mode,,,',
    '13,name_1,,string,rw,,,,,,,label,1,,utf8,12,bytes',
    '14,scene_2,,enum,ro,,,,,,a,scene,2,,,,',
    '15,picture,,raw,rw,,,,,,,icon,,,,,',
    '16,go,,enum,rw,,,,,,open|stop|close,cover_control,,,,,',
  ]), [
    'DP 2 (child_lock), bool, read and write: no role fits. It will appear as a switch named child_lock. Set "property" to rename it.',
    'DP 3 (door), bool, read-only: no role fits. It will appear as a binary sensor named door. Set "property" to rename it.',
    'DP 4 (timer), value, read and write: no role fits. It will appear as a number named timer. Set "property" to rename it.',
    'DP 5 (temp_current), value, read-only: no role fits. It will appear as a number sensor named temp_current. Set "property" to rename it.',
    'DP 6 (indicator), enum, read and write: no role fits. It will appear as a choice named indicator. Set "property" to rename it.',
    'DP 7 (phase), enum, read-only: no role fits. It will appear as a choice sensor named phase. Set "property" to rename it.',
    'DP 8 (find), enum, write-only: no role fits. It will appear as a button named find. Set "property" to rename it.',
    'DP 9 (note), string, read and write: no role fits. It will appear as a text field named note. Set "property" to rename it.',
    'DP 10 (serial), string, read-only: no role fits. It will appear as a text sensor named serial. Set "property" to rename it.',
    'DP 11 (fault), bitmap, read-only: no role is set, so it will not appear in Home Assistant.',
    'DP 12 (mode_1), enum, read and write: no role is set. It will appear as a choice named mode_l1.',
    'DP 13 (name_1), string, read and write: its role is label. It will appear as name_l1.',
    'DP 14 (scene_2), enum, read-only: its role is scene. It will appear as the trigger scene_2.',
    'DP 15 (picture), raw, read and write: its role is icon. Icons are not supported yet, so it will not appear in Home Assistant.',
    'DP 16 (go), enum, read and write: its role is cover_control. It will appear as part of the cover.',
  ]);
});

test('every DP of an export is either asked about or described', async () => {
  const root = await kitRoot();
  const file = join(root, 'export.json');
  await writeFile(file, model([1, 'switch_1'], [2, 'child_lock'], [111, 'icon_1', 'raw'], [120, 'fault', 'bitmap']));
  const {stdout} = await run(file, '--model', 'demo', '--out', root);
  for (const id of [1, 111]) assert.match(stdout, new RegExp(`^Ask the developer: DP ${id} `, 'm'));
  for (const id of [2, 120]) assert.match(stdout, new RegExp(`^DP ${id} `, 'm'));
  assert.ok(stdout.indexOf('DP 2 (child_lock)') > stdout.lastIndexOf('Ask the developer:'), stdout);
});

test('asks one question for the DPs of one kind, naming them all', () => {
  const rows = [
    ...[1, 2, 3, 4].map((n) => [23 + n, `switch_${n}`]),
    ...[1, 2, 3, 4].map((n) => [102 + n, `name_${n}`, 'string', {maxlen: 255}]),
    [107, 'scene_name_1', 'string', {maxlen: 32}], [109, 'scene_name_3', 'string', {maxlen: 64}],
    [2, 'percent_control', 'value'], [3, 'percent_state', 'value'],
    ...[1, 2, 3, 4].map((n) => [17 + n, `mode_${n}`, 'enum', {range: ['a', 'b']}]),
  ];
  const {datapoints, questions} = importExport(model(...rows), 'json');
  assert.deepEqual(questions, [
    'DPs 2-3 (percent_control, percent_state) look like cover positions: if so set "role": "cover_position" on each.',
    'DPs 18-21 (mode_1..mode_4) look like one setting per gang: if so set "property": "mode" on each, ' +
      'with "gang": 1, 2, 3, 4 in that order.',
    'DPs 24-27 (switch_1..switch_4) look like the switches of gangs 1, 2, 3, 4: if so set "role": "switch" on each, ' +
      'with "gang": 1, 2, 3, 4 in that order.',
    'DPs 103-106 (name_1..name_4) look like screen labels: if so set "role": "label" or "scene_label" on each, ' +
      `"gang": 1, 2, 3, 4 in that order, ${LABEL_FIELDS}. The export says maxlen 255.`,
    'DPs 107, 109 (scene_name_1, scene_name_3) look like screen labels: if so set "role": "label" or "scene_label" on each, ' +
      `"gang": 1, 3 in that order, ${LABEL_FIELDS}. The export says maxlen 32 (DP 107), 64 (DP 109).`,
  ]);
  assert.ok(datapoints.every((dp) => ROLE_FIELDS.every((field) => dp[field] === undefined)));
});

const MASTER = (id) =>
  `DP ${id} (switch) looks like a switch for the whole device: if so set "role": "switch" with no gang. ` +
  'A master switch beside gang switches usually stays without a role (it then appears as its own on/off entity).';
const GANGS = (ids) =>
  `DPs ${ids} (switch_1, switch_2) look like the switches of gangs 1, 2: if so set "role": "switch" on each, ` +
  'with "gang": 1, 2 in that order.';

for (const [order, rows, expected] of [
  ['before', [[13, 'switch'], [24, 'switch_1'], [25, 'switch_2']], [MASTER(13), GANGS('24-25')]],
  ['after', [[1, 'switch_1'], [2, 'switch_2'], [13, 'switch']], [GANGS('1-2'), MASTER(13)]],
]) {
  test(`asks about a master switch on its own, with its DP ${order} the gang switches`, () => {
    assert.deepEqual(importExport(model(...rows), 'json').questions, expected);
  });
}

test('keeps the step of a value DP, and leaves it out where the export has none', () => {
  const limits = {min: 50, max: 350, scale: 1, unit: '°C'};
  const fromModel = importExport(model([2, 'temp_set', 'value', {...limits, step: 5}], [3, 'timer', 'value']), 'json');
  assert.equal(fromModel.datapoints[0].step, 5);
  assert.equal('step' in fromModel.datapoints[1], false);
  assert.match(fromModel.outcomes[0], /^DP 2 \(temp_set\)/);
  const functions = [{dp_id: 2, code: 'temp_set', type: 'Integer', values: JSON.stringify({...limits, step: 5})}];
  assert.equal(importExport(JSON.stringify({functions}), 'json').datapoints[0].step, 5);
  const sheet = importExport(csv('2,temp_set,,value,rw,50,350,1,5,°C,,,,,,,', '3,timer,,value,rw,0,9,0,,s,,,,,,,'), 'csv');
  assert.deepEqual(sheet.datapoints.map(({step}) => step), [5, undefined]);
  assert.match(problemsFrom(csv('2,temp_set,,value,rw,50,350,1,half,°C,,,,,,,'), 'csv'), /DP 2 has step 'half'/);
});

test('a CSV separated by semicolons is told so', () => {
  const problems = problemsFrom(csv('24,switch_1,,bool,rw,,,,,,,,,,,,').replaceAll(',', ';'), 'csv');
  assert.match(problems, /This file uses semicolons; save it with commas\./);
});

test('a JSON export with a byte-order mark is read', async () => {
  const marked = `\uFEFF${await text('things-model.json')}`;
  assert.deepEqual(importExport(marked, 'json').datapoints, FOUR);
  const root = await kitRoot();
  const file = join(root, 'export.json');
  await writeFile(file, marked);
  await importFile(file, {model: 'demo', root});
  assert.deepEqual(JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8')).datapoints, FOUR);
});

test('a UTF-16 file is refused with what to do, and nothing is written', async () => {
  for (const [name, kind, mark] of [['things-model.json', 'json', '\uFEFF'], ['template.csv', 'csv', '\uFEFF'], ['things-model.json', 'json', '']]) {
    const root = await kitRoot();
    const file = join(root, `export.${kind}`);
    const little = Buffer.from(mark + (await text(name)), 'utf16le');
    for (const bytes of [little, Buffer.from(little).swap16()]) {
      await writeFile(file, bytes);
      await assert.rejects(importFile(file, {model: 'demo', root}), {
        problems: [`${file} is not saved as UTF-8; it looks like UTF-16. Save it as UTF-8 and import it again.`],
      });
    }
    assert.deepEqual(await filesIn(root), [`export.${kind}`]);
  }
});

test('asks nothing where no role is likely', () => {
  const rows = [[1, 'countdown_1', 'value'], [2, 'child_lock'], [3, 'switch_mode', 'enum', {range: ['a']}],
    [4, 'backlight_mode', 'enum', {range: ['a']}], [5, 'cur_power', 'string'], [6, 'control', 'enum', {range: ['up', 'down']}],
    [7, 'blob_1', 'raw'], [8, 'blob_2', 'raw']];
  assert.deepEqual(importExport(model(...rows), 'json').questions, []);
});

test('asks nothing about what a CSV already says', () => {
  const rows = ['24,switch_1,,bool,rw,,,,,,,switch,1,,,,', '18,mode_1,,bool,rw,,,,,,,,1,mode,,,', '19,mode_2,,bool,rw,,,,,,,,2,mode,,,'];
  assert.deepEqual(importExport(csv(...rows), 'csv').questions, []);
});

test('groups the DPs that have no scale', () => {
  const properties = [9, 10].map((abilityId) => ({abilityId, code: `t${abilityId}`, accessMode: 'rw', typeSpec: {type: 'value', min: 0, max: 1}}));
  assert.deepEqual(importExport(JSON.stringify({services: [{properties}]}), 'json').questions, [
    'DPs 9-10 (t9, t10) have no scale in the export: is each value shifted by any decimal places?',
  ]);
});

test('saves the open questions in the spec, without the fingerprint one', async () => {
  const root = await kitRoot();
  const {questions} = await importFile(fixture('things-model.json'), {model: 'demo', root});
  const spec = validateSpec(JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8')));
  assert.deepEqual(spec.openQuestions, [...fourQuestions(255), TIME_QUESTION]);
  assert.match(questions.at(-1), /zigbeeModel/);
  assert.equal(spec.fingerprintPlaceholder, true);
});

test('every new all-DP device is asked about the time once, and the answer stays', async () => {
  const root = await kitRoot();
  const file = join(root, 'export.json');
  const specFile = join(root, 'datapoints', 'demo.json');
  await writeFile(file, model([1, 'child_lock']));
  const again = async () => {
    await importFile(file, {model: 'demo', root, force: true});
    return JSON.parse(await readFile(specFile, 'utf8'));
  };
  const spec = await again();
  assert.deepEqual(spec.openQuestions, [TIME_QUESTION]);
  assert.deepEqual((await again()).openQuestions, [TIME_QUESTION]);
  const {openQuestions, ...answered} = spec;
  for (const timeSync of ['1970', undefined]) {
    await writeFile(specFile, JSON.stringify({...answered, timeSync}));
    const after = await again();
    assert.equal('openQuestions' in after, false);
    assert.equal(after.timeSync, timeSync);
  }
});

const run = (...args) => promisify(execFile)(process.execPath, [CLI, ...args]);

test('the command line prints what it wrote and what to ask', async () => {
  const root = await kitRoot();
  const {stdout} = await run(fixture('template.csv'), '--model', 'demo', '--manufacturer', '_TZE200_a',
    '--manufacturer', '_TZE200_b', '--zigbee-model', 'TS0601', '--out', root);
  assert.match(stdout, /demo\.json/);
  assert.match(stdout, /Ask the developer: DP 103 \(name_1\)/);
  assert.match(stdout, /saved in .*demo\.json under "openQuestions".*npm run build skips/);
  assert.ok(stdout.endsWith(
    'The roles the kit knows: switch, label, scene_label, scene, backlight, power, current, voltage, energy, ' +
      'cover_control, cover_position, icon.\n',
  ));
  const spec = JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8'));
  assert.deepEqual(spec.manufacturerNames, ['_TZE200_a', '_TZE200_b']);
});

test('writes the source file when there is none, says so, and never overwrites one', async () => {
  const root = await kitRoot();
  const file = join(root, 'src', 'devices', 'demo.mjs');
  const args = [fixture('template.csv'), '--model', 'demo', '--name', "Bob's switch", '--out', root];
  assert.ok((await run(...args)).stdout.includes(`Wrote ${file}, which builds the device from its spec.\n`));
  assert.equal(
    await readFile(file, 'utf8'),
    "import spec from '../../datapoints/demo.json' with {type: 'json'};\n" +
      "import {defineTuyaDevice} from '../lib/define.mjs';\n\n" +
      "export default defineTuyaDevice(spec, {description: \"Bob's switch\"});\n",
  );

  await writeFile(file, '// mine\n');
  const {stdout} = await run(...args, '--force');
  assert.ok(stdout.includes(`Kept ${file} as it is.\n`));
  assert.equal(await readFile(file, 'utf8'), '// mine\n');
});

test('the source file an import writes builds', async () => {
  const root = await kitRoot();
  // Every character that would end or break a string in the source.
  await run(fixture('template.csv'), '--model', 'demo', '--name', 'A "b" \'c\' \\ \r\n${d}', '--out', root);
  const specFile = join(root, 'datapoints', 'demo.json');
  const {openQuestions, ...spec} = JSON.parse(await readFile(specFile, 'utf8'));
  await writeFile(specFile, JSON.stringify(spec));
  await cp(fileURLToPath(new URL('../src/lib', import.meta.url)), join(root, 'src', 'lib'), {recursive: true});
  const build = fileURLToPath(new URL('../scripts/build.mjs', import.meta.url));
  const {stdout} = await promisify(execFile)(process.execPath, [build, '--root', root]);
  assert.equal(stdout, 'Wrote converters/demo.mjs\n');
});

test('the command line fails with plain sentences and no stack trace', async () => {
  const root = await kitRoot();
  const cases = [
    [[fixture('bad-datapoints.json'), '--model', 'demo'], /DP id 24 is used twice/],
    [[fixture('missing.json'), '--model', 'demo'], /Cannot read .*missing\.json\. Check the path/],
    [[fixture('template.csv')], /--model/],
    [[fixture('template.csv'), '--model', 'demo', '--colour'], /--colour/],
    [['export.xlsx', '--model', 'demo'], /templates\/datapoints\.csv/],
  ];
  for (const [args, message] of cases) {
    await assert.rejects(run(...args, '--out', root), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, message);
      assert.doesNotMatch(error.stderr, /^\s+at |node:internal/m);
      return true;
    });
  }
  assert.deepEqual(await filesIn(root), []);
});

for (const {what, datapoints, problem} of UNUSABLE) {
  test(`the command line refuses ${what} and writes nothing`, async () => {
    const root = await kitRoot();
    const file = join(root, 'export.csv');
    const cell = (dp, column) => (column === 'values' ? dp.values?.join('|') : dp[column]) ?? '';
    const rows = datapoints.map((dp) => HEADER.split(',').map((column) => cell(dp, column)).join(','));
    await writeFile(file, csv(...rows));
    await assert.rejects(run(file, '--model', 'demo', '--out', root), {
      code: 1,
      stderr: `The export has 1 problem:\n- ${problem}\n`,
    });
    assert.deepEqual(await filesIn(root), ['export.csv']);
  });
}
