// Importing a newer export into a spec that already holds a developer's work.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {importFile} from '../scripts/import.mjs';

const CLI = fileURLToPath(new URL('../scripts/import.mjs', import.meta.url));
const folders = [];
after(() => Promise.all(folders.map((folder) => rm(folder, {recursive: true, force: true}))));

const dp = (abilityId, code, typeSpec = {type: 'bool'}, name = code) => ({abilityId, code, name, accessMode: 'rw', typeSpec});
const value = (more = {}) => ({type: 'value', min: 0, max: 100, scale: 0, unit: '', ...more});
const string = {type: 'string', maxlen: 255};

const OLD = [
  dp(1, 'switch_1'), dp(2, 'mode', {type: 'enum', range: ['a', 'b']}), dp(3, 'gone'), dp(4, 'level', value()),
  dp(103, 'name_1', string),
];
// DP 1 and 103 stay, DP 2 changes type, DP 3 goes, DP 4 changes range only and DP 5 is new.
const NEW = [
  dp(1, 'switch_1'), dp(2, 'mode', {type: 'bool'}), dp(4, 'level', value({max: 50})), dp(5, 'switch_2'),
  dp(103, 'name_1', string),
];

/** A kit root with OLD imported; `write` saves an export, `spec` reads and `edit` changes the spec. */
async function imported(properties = OLD, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-reimport-'));
  folders.push(root);
  const file = join(root, 'datapoints', 'demo.json');
  const write = async (name, list) => {
    await writeFile(join(root, name), JSON.stringify({services: [{properties: list}]}));
    return join(root, name);
  };
  const spec = async () => JSON.parse(await readFile(file, 'utf8'));
  const edit = async (change) => {
    const current = await spec();
    change(current, Object.fromEntries(current.datapoints.map((each) => [each.id, each])));
    await writeFile(file, JSON.stringify(current));
  };
  await importFile(await write('old.json', properties), {model: 'demo', root, ...options});
  const again = async (list, more = {}) => importFile(await write('new.json', list), {model: 'demo', root, force: true, ...more});
  return {root, file, write, spec, edit, again};
}

const LABEL = {role: 'label', gang: 1, encoding: 'utf8', maxLength: 12, maxUnit: 'bytes'};

const answerAll = (spec, byId) => {
  delete spec.openQuestions;
  Object.assign(byId[1], {role: 'switch', gang: 1, name: 'Ceiling'});
  Object.assign(byId[2], {property: 'way', name: 'Way'});
  Object.assign(byId[4], {property: 'brightness', name: 'Brightness'});
  Object.assign(byId[103], LABEL);
};

test('without --force it refuses, and says what --force does', async () => {
  const kit = await imported();
  const file = await kit.write('new.json', NEW);
  await assert.rejects(importFile(file, {model: 'demo', root: kit.root}), {
    message: /already exists\. Add --force to import the new export into it: role, gang, property, encoding, maxLength, maxUnit and hand-edited names are kept for every DP whose id, code and type are unchanged; a changed range or values list is taken from the new export/,
  });
});

test('keeps the hand work of DPs with the same code and type, drops it for changed ones, and says what changed', async () => {
  const kit = await imported();
  await kit.edit(answerAll);
  const {changes, questions} = await kit.again(NEW, {zigbeeModel: 'TS0601', manufacturers: ['_TZE200_abc']});
  assert.deepEqual(changes, [
    'DPs added: 5 (switch_2).',
    'DPs removed: 3 (gone).',
    'DPs whose code or type changed, so their hand-set fields are dropped: 2 (mode).',
    'DP 4 (level): max 100 → 50.',
  ]);
  const {datapoints, openQuestions} = await kit.spec();
  const byId = Object.fromEntries(datapoints.map((each) => [each.id, each]));
  assert.deepEqual(Object.keys(byId), ['1', '2', '4', '5', '103']);
  assert.deepEqual(byId[1], {id: 1, code: 'switch_1', name: 'Ceiling', type: 'bool', access: 'rw', role: 'switch', gang: 1});
  assert.deepEqual(byId[103], {id: 103, code: 'name_1', name: 'name_1', type: 'string', access: 'rw', ...LABEL});
  assert.deepEqual(byId[2], {id: 2, code: 'mode', name: 'mode', type: 'bool', access: 'rw'});
  assert.deepEqual(byId[4], {
    id: 4, code: 'level', name: 'Brightness', type: 'value', access: 'rw', min: 0, max: 50, scale: 0, unit: '',
    property: 'brightness',
  });
  // Only the new switch is asked about: what was answered stays answered.
  assert.deepEqual(openQuestions, ['DP 5 (switch_2) looks like the switch of gang 2: if so set "role": "switch", "gang": 2.']);
  assert.deepEqual(questions, openQuestions);
});

test('a changed DP gets its question again', async () => {
  const kit = await imported([dp(1, 'switch_1'), dp(9, 'cur_power', value())]);
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    byId[9].role = 'power';
  });
  await kit.again([dp(1, 'switch_1'), dp(9, 'cur_power', {type: 'enum', range: ['a']})]);
  await kit.edit((spec) => { delete spec.openQuestions; });
  await kit.again([dp(1, 'switch_1'), dp(9, 'cur_power', value({max: 500}))]);
  const spec = await kit.spec();
  assert.equal(spec.datapoints[1].role, undefined);
  assert.deepEqual(spec.openQuestions, ['DP 9 (cur_power) looks like the power reading: if so set "role": "power".']);
});

test('a question still open stays, even when its DP is half answered', async () => {
  const kit = await imported([dp(1, 'switch_1'), dp(9, 'cur_power', value())]);
  const before = (await kit.spec()).openQuestions;
  await kit.edit((spec, byId) => {
    byId[1].role = 'switch';
    spec.openQuestions.push('Is there a buzzer?');
  });
  const {changes} = await kit.again([dp(1, 'switch_1'), dp(9, 'cur_power', value())]);
  assert.deepEqual(changes, ['No DP was added, removed or changed.']);
  assert.deepEqual((await kit.spec()).openQuestions.toSorted(), [...before, 'Is there a buzzer?'].toSorted());
});

test('an answered scale, unit and renamed enum value survive an export that did not change', async () => {
  const list = [dp(1, 'temp', {type: 'value', min: 0, max: 100}), dp(2, 'control', {type: 'enum', range: ['OPEN', 'STOP', 'CLOSE']})];
  const kit = await imported(list);
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    Object.assign(byId[1], {scale: 1, unit: '°C'});
    Object.assign(byId[2], {role: 'cover_control', values: ['open', 'stop', 'close']});
  });
  const {changes} = await kit.again(list);
  assert.deepEqual(changes, ['No DP was added, removed or changed.']);
  const {datapoints, openQuestions} = await kit.spec();
  assert.deepEqual([datapoints[0].scale, datapoints[0].unit], [1, '°C']);
  assert.deepEqual(datapoints[1].values, ['open', 'stop', 'close']);
  assert.equal(datapoints[1].role, 'cover_control');
  assert.equal(openQuestions, undefined);
});

test('a name the export changed follows the export, unless the developer had edited it', async () => {
  const kit = await imported([dp(1, 'a', {type: 'bool'}, 'Old one'), dp(2, 'b', {type: 'bool'}, 'Old two')]);
  await kit.edit((spec, byId) => { byId[2].name = 'Mine'; });
  await kit.again([dp(1, 'a', {type: 'bool'}, 'New one'), dp(2, 'b', {type: 'bool'}, 'New two')]);
  assert.deepEqual((await kit.spec()).datapoints.map(({name}) => name), ['New one', 'Mine']);
});

test('the newer export may be saved over the kept raw copy', async () => {
  const kit = await imported();
  await kit.edit(answerAll);
  const raw = join(kit.root, 'datapoints', 'raw', 'demo.json');
  await writeFile(raw, JSON.stringify({services: [{properties: NEW}]}));
  await importFile(raw, {model: 'demo', root: kit.root, force: true});
  const byId = Object.fromEntries((await kit.spec()).datapoints.map((each) => [each.id, each]));
  assert.equal(byId[1].role, 'switch');
  assert.equal(byId[4].property, 'brightness');
  assert.equal(byId[4].max, 50);
});

test('keeps the top-level fields unless the command line gives them', async () => {
  const kit = await imported([dp(1, 'switch_1')], {name: 'First', zigbeeModel: 'TS0601', manufacturers: ['_TZE200_abc']});
  await kit.edit((spec) => { spec.tuyaProductId = 'abc123'; });
  await kit.again([dp(1, 'switch_1')]);
  const top = ({name, zigbeeModel, manufacturerNames, fingerprintPlaceholder, tuyaProductId}) =>
    ({name, zigbeeModel, manufacturerNames, fingerprintPlaceholder, tuyaProductId});
  const kept = {
    name: 'First', zigbeeModel: 'TS0601', manufacturerNames: ['_TZE200_abc'], fingerprintPlaceholder: false,
    tuyaProductId: 'abc123',
  };
  assert.deepEqual(top(await kit.spec()), kept);
  await kit.again([dp(1, 'switch_1')], {name: 'Second', manufacturers: ['_TZE200_def']});
  assert.deepEqual(top(await kit.spec()), {...kept, name: 'Second', manufacturerNames: ['_TZE200_def']});
});

test('a placeholder fingerprint stays until both halves are given', async () => {
  const kit = await imported([dp(1, 'switch_1')]);
  const {questions} = await kit.again([dp(1, 'switch_1')], {zigbeeModel: 'TS0601'});
  assert.equal((await kit.spec()).fingerprintPlaceholder, true);
  assert.match(questions.at(-1), /zigbeeModel/);
  await kit.again([dp(1, 'switch_1')], {zigbeeModel: 'TS0601', manufacturers: ['_TZE200_abc']});
  assert.equal((await kit.spec()).fingerprintPlaceholder, false);
});

test('writes nothing when the old spec cannot be read or the merge does not hold together', async () => {
  const kit = await imported();
  await writeFile(kit.file, '{');
  await assert.rejects(kit.again(NEW), /hand-set fields cannot be carried over/);
  assert.equal(await readFile(kit.file, 'utf8'), '{');

  const other = await imported([dp(1, 'a')]);
  await other.edit((spec, byId) => { byId[1].role = 'switch'; });
  const before = await readFile(other.file, 'utf8');
  await assert.rejects(other.again([dp(1, 'a'), dp(2, 'state')]), /both be the property 'state'/);
  assert.equal(await readFile(other.file, 'utf8'), before);
});

test('the command line prints what changed', async () => {
  const kit = await imported();
  await kit.edit(answerAll);
  const file = await kit.write('new.json', NEW);
  const {stdout} = await promisify(execFile)(process.execPath, [CLI, file, '--model', 'demo', '--force', '--out', kit.root]);
  assert.match(stdout, /^DPs added: 5 \(switch_2\)\.$/m);
  assert.match(stdout, /^DPs removed: 3 \(gone\)\.$/m);
});

test('a new DP is asked about with its answered brothers in mind', async () => {
  const mode = (n) => dp(17 + n, `mode_${n}`);
  const kit = await imported([mode(1), mode(2)]);
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    Object.assign(byId[18], {property: 'mode', gang: 1});
    Object.assign(byId[19], {property: 'mode', gang: 2});
  });
  await kit.again([mode(1), mode(2), mode(3)]);
  assert.deepEqual((await kit.spec()).openQuestions, [
    'DP 20 (mode_3) looks like one setting per gang: if so set "property": "mode", "gang": 3.',
  ]);
});

test('a raised maximum keeps the property and the name, and the run prints the change', async () => {
  const countdown = (max) => [dp(9, 'countdown_1', value({max}))];
  const kit = await imported(countdown(100));
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    Object.assign(byId[9], {property: 'countdown', name: 'Timer'});
  });
  const file = await kit.write('new.json', countdown(200));
  const {stdout} = await promisify(execFile)(process.execPath, [CLI, file, '--model', 'demo', '--force', '--out', kit.root]);
  assert.match(stdout, /^DP 9 \(countdown_1\): max 100 → 200\.$/m);
  assert.doesNotMatch(stdout, /dropped|Ask the developer: DP/);
  const [kept] = (await kit.spec()).datapoints;
  assert.deepEqual([kept.property, kept.name, kept.max], ['countdown', 'Timer', 200]);
});

test("the export's own new range and values win over a hand correction, and are printed", async () => {
  const list = (max, range) => [dp(1, 'level', value({max})), dp(2, 'way', {type: 'enum', range})];
  const kit = await imported(list(100, ['a', 'b']));
  await kit.edit((spec, byId) => {
    byId[1].max = 90;
    byId[2].values = ['left', 'right'];
  });
  const {changes} = await kit.again(list(200, ['a', 'b', 'c']));
  assert.deepEqual(changes, ['DP 1 (level): max 100 → 200.', 'DP 2 (way): values [a, b] → [a, b, c].']);
  const [level, way] = (await kit.spec()).datapoints;
  assert.equal(level.max, 200);
  assert.deepEqual(way.values, ['a', 'b', 'c']);
});

test('a scale the newer export no longer gives stays as the spec has it', async () => {
  const kit = await imported([dp(1, 'temp', value({scale: 1}))]);
  const {changes} = await kit.again([dp(1, 'temp', {type: 'value', min: 0, max: 100, unit: ''})]);
  assert.deepEqual(changes, ['No DP was added, removed or changed.']);
  assert.equal((await kit.spec()).datapoints[0].scale, 1);
});

test('writes nothing when the kept cover role no longer fits the new values', async () => {
  const control = (range) => [dp(1, 'control', {type: 'enum', range})];
  const kit = await imported(control(['open', 'stop', 'close']));
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    byId[1].role = 'cover_control';
  });
  const before = await readFile(kit.file, 'utf8');
  await assert.rejects(kit.again(control(['open', 'close'])), /open, stop and close/);
  assert.equal(await readFile(kit.file, 'utf8'), before);
});

const HEADER = 'id,code,name,type,access,min,max,scale,step,unit,values,role,gang,property,encoding,maxLength,maxUnit';

test('role, gang and property all come from the spec or all from the newer export', async () => {
  const root = (await imported([dp(1, 'a')])).root;
  const file = join(root, 'export.csv');
  const load = async (cells) => {
    await writeFile(file, `${HEADER}\n5,thing,,bool,rw,,,,,,,${cells},,,\n`);
    await importFile(file, {model: 'sheet', root, force: true});
    const [{role, gang, property}] = JSON.parse(await readFile(join(root, 'datapoints', 'sheet.json'), 'utf8')).datapoints;
    return {role, gang, property};
  };
  await load(',1,mode');
  // Nothing was edited by hand, so the newer export decides all three.
  assert.deepEqual(await load('switch,2,'), {role: 'switch', gang: 2, property: undefined});
  const specFile = join(root, 'datapoints', 'sheet.json');
  const spec = JSON.parse(await readFile(specFile, 'utf8'));
  spec.datapoints[0].gang = 3;
  await writeFile(specFile, JSON.stringify(spec));
  // One of the three was edited by hand, so the spec keeps all three.
  assert.deepEqual(await load(',4,other'), {role: 'switch', gang: 3, property: undefined});
});

test('only the newest raw export is kept, whatever its format, and the import says what it deleted', async () => {
  const kit = await imported([dp(1, 'level', value())]);
  const raw = (kind) => join(kit.root, 'datapoints', 'raw', `demo.${kind}`);
  const sheet = join(kit.root, 'new.csv');
  await writeFile(sheet, `${HEADER}\n1,level,,value,rw,0,100,0,,,,,,,,,\n`);
  const run = (file) =>
    promisify(execFile)(process.execPath, [CLI, file, '--model', 'demo', '--force', '--out', kit.root]);
  const {stdout} = await run(sheet);
  assert.ok(stdout.includes(`Deleted ${raw('json')}, the earlier raw export in the other format.\n`), stdout);
  assert.deepEqual(await readdir(join(kit.root, 'datapoints', 'raw')), ['demo.csv']);

  // A fresh clone gives every file one time, so a second copy could be taken for the earlier export.
  const again = await run(await kit.write('newer.json', [dp(1, 'level', value({max: 200}))]));
  assert.match(again.stdout, /^DP 1 \(level\): max 100 → 200\.$/m);
  assert.deepEqual(await readdir(join(kit.root, 'datapoints', 'raw')), ['demo.json']);
  assert.doesNotMatch((await run(await kit.write('same.json', [dp(1, 'level', value())]))).stdout, /Deleted/);
});

test('an export already in the raw folder is compared with the copy in the other format', async () => {
  const kit = await imported([dp(1, 'level', value())]);
  const sheet = join(kit.root, 'datapoints', 'raw', 'demo.csv');
  await writeFile(sheet, `${HEADER}\n1,level,,value,rw,0,200,0,,,,,,,,,\n`);
  await kit.edit((spec, byId) => { byId[1].min = 5; });
  const {changes} = await importFile(sheet, {model: 'demo', root: kit.root, force: true});
  assert.deepEqual(changes, ['DP 1 (level): max 100 → 200.']);
  assert.equal((await kit.spec()).datapoints[0].min, 5);
});

test('a step the export adds or changes is taken and printed', async () => {
  const kit = await imported([dp(1, 'temp', value())]);
  assert.deepEqual((await kit.again([dp(1, 'temp', value({step: 5}))])).changes, ['DP 1 (temp): step none → 5.']);
  assert.equal((await kit.spec()).datapoints[0].step, 5);
});

test('a declared difference stays while the export says the same, and goes when the export changes', async () => {
  const list = (more) => [dp(1, 'temp', value({step: 5, ...more})), dp(2, 'mode', {type: 'enum', range: ['a', 'b']}), dp(3, 'raw_id')];
  const kit = await imported(list());
  await kit.edit((spec, byId) => {
    delete spec.openQuestions;
    Object.assign(byId[1], {max: 90, access: 'ro', property: 'room', differsFromExport: {max: 'it stops there', access: 'it only reports', step: 'none'}});
    delete byId[1].step;
    Object.assign(byId[2], {type: 'bool', property: 'way', differsFromExport: {type: 'it is an on/off switch'}});
    delete byId[2].values;
    byId[2].differsFromExport.values = 'it is an on/off switch';
    Object.assign(byId[3], {id: 30, property: 'thing', differsFromExport: {id: 'the DP list says 30'}});
  });
  const before = await kit.spec();
  assert.deepEqual((await kit.again(list())).changes, ['No DP was added, removed or changed.']);
  assert.deepEqual(await kit.spec(), before);

  const {changes} = await kit.again(list({max: 200}));
  assert.deepEqual(changes, ['DP 1 (temp): max 100 → 200.']);
  const [temp, ...others] = (await kit.spec()).datapoints;
  assert.deepEqual([temp.max, temp.access, temp.step, temp.property], [200, 'ro', undefined, 'room']);
  assert.deepEqual(temp.differsFromExport, {access: 'it only reports', step: 'none'});
  assert.deepEqual(others, before.datapoints.slice(1));
});
