import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {frame, loadConverter, mockDevice, report, resolve, set, withDefinitions} from './harness.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

let def;
let device;

before(async () => {
  const defs = await loadConverter(fixture('upstream-m8pro.mjs'));
  device = mockDevice({modelID: 'TS0601', manufacturerName: '_TZE284_atuj3i0w'});
  def = await withDefinitions(defs, () => resolve(device));
  // Without this, a harness that never registered the file would still pass on ZHC's own M8Pro.
  assert.equal(def.model, 'harness-fixture');
});

test('a file loads from an empty folder with only node_modules', async () => {
  const defs = await loadConverter(fixture('upstream-m8pro.mjs'));
  assert.equal(defs.length, 1);
  assert.equal(defs[0].model, 'harness-fixture');
});

test('set state_l1 ON sends DP 24 as bool true', async () => {
  const frames = await set(def, device, {state_l1: 'ON'});
  assert.deepEqual(frames, [frame.bool(24, true)]);
});

test('set name_l1 sends DP 103 in the upstream label encoding', async () => {
  const frames = await set(def, device, {name_l1: 'Hi'});
  assert.deepEqual(frames, [frame.string(103, '00480069')]);
});

test('a report of DP 25 true decodes to state_l2 ON', async () => {
  assert.deepEqual(await report(def, device, [frame.bool(25, true)]), {state_l2: 'ON'});
});

test('a report of DP 103 decodes the label', async () => {
  assert.deepEqual(await report(def, device, [frame.string(103, '00480069')]), {name_l1: 'Hi'});
});

test('a file that imports a repository path fails to load', async () => {
  await assert.rejects(loadConverter(fixture('imports-repo-file.mjs')), /Cannot find module|ERR_MODULE_NOT_FOUND/);
});

test('withDefinitions removes the definition again, also when its function throws', async () => {
  const fingerprint = {modelID: 'TS0601', manufacturerName: '_TZE284_atuj3i0w'};
  const model = async () => (await resolve(mockDevice(fingerprint))).model;
  const defs = await loadConverter(fixture('upstream-m8pro.mjs'));

  assert.equal(await withDefinitions(defs, model), 'harness-fixture');
  assert.equal(await model(), 'M8Pro');

  const fail = async () => {
    assert.equal(await model(), 'harness-fixture');
    throw new Error('stop here');
  };
  await assert.rejects(withDefinitions(defs, fail), /stop here/);
  assert.equal(await model(), 'M8Pro');
});

test('resolve says which device no definition matches', async () => {
  const unknown = mockDevice({modelID: 'TS0601', manufacturerName: '_TZE200_maxsenex_unknown'});
  await assert.rejects(resolve(unknown), {
    message: 'No definition matches TS0601 / _TZE200_maxsenex_unknown. Check the fingerprint in the converter.',
  });
});
