import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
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

const FOUR = [
  {id: 19, code: 'cur_power', name: 'cur_power', type: 'value', access: 'ro', min: 0, max: 50000, scale: 1, unit: 'W'},
  {id: 24, code: 'switch_1', name: 'switch_1', type: 'bool', access: 'rw'},
  {id: 37, code: 'indicator', name: 'indicator', type: 'enum', access: 'rw', values: ['status', 'position', 'off']},
  {id: 103, code: 'name_1', name: 'name_1', type: 'string', access: 'rw'},
];
const HEADER = 'id,code,name,type,access,min,max,scale,unit,values,role,gang,property,encoding,maxLength,maxUnit';
const csv = (...rows) => [HEADER, ...rows, ''].join('\n');
const scaleQuestion = (dp) => `${dp} has no scale in the export: is its value shifted by any decimal places?`;
const LABEL_QUESTION = 'DP 103 (name_1) looks like a screen label: which encoding and maximum length does it use?';

for (const [name, kind] of [['things-model.json', 'json'], ['device-specification.json', 'json'], ['template.csv', 'csv']]) {
  test(`imports ${name} and asks about the label instead of giving it a role`, async () => {
    const {datapoints, questions} = importExport(await text(name), kind);
    assert.deepEqual(datapoints, FOUR);
    assert.deepEqual(questions, [LABEL_QUESTION]);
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
  const row = '103,name_1,"Name, ""left""",string,rw,,,,,,label,1,,utf8,12,chars';
  const {datapoints, questions} = importExport(`\uFEFF${HEADER}\r\n${row}\r\n,,,,,,,,,,,,,,,\r\n`, 'csv');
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
  assert.deepEqual(questions, [scaleQuestion('DP 19 (cur_power)')]);
});

test('asks about a missing scale in a device specification', () => {
  const values = JSON.stringify({min: 0, max: 10, unit: 'W'});
  const spec = {status: [{dp_id: 19, code: 'cur_power', type: 'Integer', values}]};
  const {datapoints, questions} = importExport(JSON.stringify(spec), 'json');
  assert.equal(datapoints[0].scale, 0);
  assert.deepEqual(questions, [scaleQuestion('DP 19 (cur_power)')]);
});

test('asks about a blank scale and a blank unit in the CSV', () => {
  const {datapoints, questions} = importExport(csv('19,cur_power,,value,ro,0,10,,,,,,,,,'), 'csv');
  assert.equal(datapoints[0].scale, 0);
  assert.equal(datapoints[0].unit, '');
  assert.deepEqual(questions, [
    scaleQuestion('DP 19 (cur_power)'),
    'DP 19 (cur_power) has no unit in the export: which unit is it, or does it have none?',
  ]);
});

test('a role-less DP with a gang and a property comes in by CSV', () => {
  const {datapoints} = importExport(csv('5,mode_2,,enum,rw,,,,,a|b,,2,mode,,,'), 'csv');
  assert.deepEqual(datapoints, [
    {id: 5, code: 'mode_2', name: 'mode_2', type: 'enum', access: 'rw', values: ['a', 'b'], gang: 2, property: 'mode'},
  ]);
});

test('an inch mark inside an unquoted cell is only a character', () => {
  const rows = ['1,one,3" screen,bool,rw,,,,,,,,,,,', '2,two,4" screen,bool,rw,,,,,,,,,,,'];
  const {datapoints} = importExport(csv(...rows), 'csv');
  assert.deepEqual(datapoints.map((dp) => dp.name), ['3" screen', '4" screen']);
});

test('reports a quoted cell that is never closed', () => {
  const rows = ['1,one,,bool,rw,,,,,,,,,,,', '2,two,"Two,bool,rw,,,,,,,,,,,', '3,three,,bool,rw,,,,,,,,,,,'];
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
  assert.deepEqual(questions, [LABEL_QUESTION]);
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

test('does not overwrite a spec without force', async () => {
  const root = await kitRoot();
  const file = join(root, 'datapoints', 'demo.json');
  await importFile(fixture('template.csv'), {model: 'demo', root});
  const first = await readFile(file, 'utf8');
  await assert.rejects(importFile(fixture('things-model.json'), {model: 'demo', name: 'New', root}), /--force/);
  assert.equal(await readFile(file, 'utf8'), first);
  assert.deepEqual(await filesIn(root), ['datapoints', 'datapoints/demo.json', 'datapoints/raw', 'datapoints/raw/demo.csv']
    .map((path) => join(...path.split('/'))));
  await importFile(fixture('things-model.json'), {model: 'demo', name: 'New', root, force: true});
  assert.equal(JSON.parse(await readFile(file, 'utf8')).name, 'New');
});

test('a model name cannot lead outside the datapoints folder', async () => {
  const root = await kitRoot();
  await assert.rejects(importFile(fixture('template.csv'), {model: '../demo', root}), SpecError);
  assert.deepEqual(await filesIn(root), []);
});

const run = (...args) => promisify(execFile)(process.execPath, [CLI, ...args]);

test('the command line prints what it wrote and what to ask', async () => {
  const root = await kitRoot();
  const {stdout} = await run(fixture('template.csv'), '--model', 'demo', '--manufacturer', '_TZE200_a',
    '--manufacturer', '_TZE200_b', '--zigbee-model', 'TS0601', '--out', root);
  assert.match(stdout, /demo\.json/);
  assert.match(stdout, /Ask the developer: DP 103 \(name_1\)/);
  const spec = JSON.parse(await readFile(join(root, 'datapoints', 'demo.json'), 'utf8'));
  assert.deepEqual(spec.manufacturerNames, ['_TZE200_a', '_TZE200_b']);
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
