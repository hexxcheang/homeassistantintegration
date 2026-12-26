import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import * as zhc from 'zigbee-herdsman-converters';
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';
import {brandedReuse, exposedProperties} from '../src/lib/reuse.mjs';
import {mockDevice, resolve, withDefinitions} from './harness.mjs';

const plug = JSON.parse(await readFile(new URL('../datapoints/example-reuse-plug.json', import.meta.url), 'utf8'));
const screen = {
  ...plug, model: 'example-reuse-screen', zigbeeModel: 'TS0601', manufacturerNames: ['_TZE284_atuj3i0w'],
  reuse: {vendor: 'Tuya', model: 'M8Pro'},
};
const deviceFor = (spec) => mockDevice({modelID: spec.zigbeeModel, manufacturerName: spec.manufacturerNames[0]});
const {access: ea, presets: e} = exposes;

test('only the identity of the upstream definition changes, and the original is left alone', async () => {
  const upstream = await zhc.findDefinition(deviceFor(plug));
  const before = {...upstream};
  const {fingerprint, model, vendor, description, ...rest} = await brandedReuse(plug);
  assert.deepEqual(fingerprint, [{modelID: 'TS011F', manufacturerName: plug.manufacturerNames[0]}]);
  assert.deepEqual({model, vendor, description}, {model: plug.model, vendor: 'Maxsen', description: plug.name});
  for (const key of ['zigbeeModel', 'whiteLabel']) assert.equal(key in rest, false, key);
  for (const [key, value] of Object.entries(rest)) assert.equal(value, upstream[key], key);
  assert.deepEqual({...upstream}, before);
});

test('the options are added to what upstream has', async () => {
  const definition = await brandedReuse(screen, {
    description: 'Another text',
    exposes: [e.text('note', ea.STATE_SET)],
    extend: [m.identify()],
    datapoints: [[200, 'note', {from: (v) => v, to: (v) => v}]],
  });
  assert.equal(definition.description, 'Another text');
  const upstream = await zhc.findDefinition(deviceFor(screen));
  const device = deviceFor(screen);
  const resolved = await withDefinitions([definition], () => resolve(device));
  const found = exposedProperties(resolved, device);
  for (const property of [...exposedProperties(zhc.prepareDefinition(upstream), device), 'note', 'identify']) {
    assert.ok(found.includes(property), property);
  }
  const ids = (definitionMeta) => definitionMeta.tuyaDatapoints.map(([id]) => id);
  assert.deepEqual(ids(resolved.meta), [...ids(upstream.meta), 200]);
});

test('an external converter for the same device is never taken for the upstream one', async () => {
  // Zigbee2MQTT imports a converter again while its earlier version is still registered.
  for (const spec of [plug, screen]) {
    const upstream = await zhc.findDefinition(deviceFor(spec));
    const first = await brandedReuse(spec, {exposes: [e.text('note', ea.STATE)]});
    const second = await withDefinitions([first], () => brandedReuse(spec));
    assert.equal(second.extend, upstream.extend);
    assert.equal(second.configure, upstream.configure);
  }
});

test('says what is wrong with a spec it cannot use', async () => {
  const cases = [
    [{reuse: undefined, fictional: false, datapoints: [{id: 1, code: 'a', name: 'A', type: 'bool', access: 'rw'}]}, /has no "reuse"/],
    [{schema: 2}, /Set "schema" to 1/],
    [{fingerprintPlaceholder: true}, /placeholder fingerprint/],
    [{zigbeeModel: 'TS0601', manufacturerNames: ['_TZE200_maxsenex1']}, /TS0601 _TZE200_maxsenex1 is not in this version of zigbee-herdsman-converters/],
    [{zigbeeModel: 'TS0601', manufacturerNames: ['_TZE284_atuj3i0w', '_TZE200_viy9ihs7']}, /different upstream devices/],
  ];
  for (const [change, message] of cases) await assert.rejects(brandedReuse({...plug, ...change}), message);
});
