// Importing a newer export into a spec that already holds a developer's work.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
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
// DP 1 and 103 stay, DP 2 changes type, DP 3 goes, DP 4 changes range and DP 5 is new.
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
    message: /already exists\. Add --force to import the new export into it: role, gang, property, encoding, maxLength, maxUnit and hand-edited names are kept for every DP whose id, code, type and range are unchanged/,
  });
});

test('keeps the hand work of unchanged DPs, drops it for changed ones, and says what changed', async () => {
  const kit = await imported();
  await kit.edit(answerAll);
  const {changes, questions} = await kit.again(NEW, {zigbeeModel: 'TS0601', manufacturers: ['_TZE200_abc']});
  assert.deepEqual(changes, [
    'DPs added: 5 (switch_2).',
    'DPs removed: 3 (gone).',
    'DPs whose code, type or range changed, so their hand-set fields are dropped: 2 (mode), 4 (level).',
  ]);
  const {datapoints, openQuestions} = await kit.spec();
  const byId = Object.fromEntries(datapoints.map((each) => [each.id, each]));
  assert.deepEqual(Object.keys(byId), ['1', '2', '4', '5', '103']);
  assert.deepEqual(byId[1], {id: 1, code: 'switch_1', name: 'Ceiling', type: 'bool', access: 'rw', role: 'switch', gang: 1});
  assert.deepEqual(byId[103], {id: 103, code: 'name_1', name: 'name_1', type: 'string', access: 'rw', ...LABEL});
  assert.deepEqual(byId[2], {id: 2, code: 'mode', name: 'mode', type: 'bool', access: 'rw'});
  assert.deepEqual(byId[4], {id: 4, code: 'level', name: 'level', type: 'value', access: 'rw', min: 0, max: 50, scale: 0, unit: ''});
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
  assert.equal(byId[4].property, undefined);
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
