import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import {valueConverter} from 'zigbee-herdsman-converters/lib/tuya';
import {defineTuyaDevice} from '../src/lib/define.mjs';
import {SpecError} from '../src/lib/spec.mjs';
import {frame, mockDevice, report, resolve, set, withDefinitions} from './harness.mjs';

const {access: ea, presets: e} = exposes;
const readSpec = async (model) =>
  JSON.parse(await readFile(new URL(`fixtures/specs/${model}.json`, import.meta.url), 'utf8'));

const deviceFor = (spec) => mockDevice({modelID: spec.zigbeeModel, manufacturerName: spec.manufacturerNames[0]});

async function open(spec, options) {
  const device = deviceFor(spec);
  const definition = await withDefinitions([defineTuyaDevice(spec, options)], () => resolve(device));
  assert.equal(definition.model, spec.model);
  return {
    definition,
    device,
    set: (values) => set(definition, device, values),
    report: (...dps) => report(definition, device, dps),
  };
}

const screen = await open(await readSpec('example-screen'));
const meter = await open(await readSpec('example-meter'));
const coverSpec = await readSpec('example-cover');
const cover = await open(coverSpec);

const bytesOf = (text) => [...Buffer.from(text, 'utf8')];
/** The text as ZHC frames it: one character per UTF-8 byte. */
const wireText = (text) => String.fromCharCode(...bytesOf(text));

// [device, what, property, value, frame]: a set sends the frame, and a report of it gives the value.
const BOTH_WAYS = [
  [screen, 'switch with a gang', 'state_l1', 'ON', frame.bool(24, true)],
  [screen, 'switch with another gang', 'state_l2', 'OFF', frame.bool(25, false)],
  [screen, 'label in utf8-hex4', 'name_l1', 'Hi', frame.string(103, '00480069')],
  [screen, 'label in utf8', 'name_l2', 'Lampu 灯', frame.string(104, wireText('Lampu 灯'))],
  [screen, 'scene label in utf8-raw', 'scene_name_l1', '灯灯', frame.raw(107, bytesOf('灯灯'))],
  [screen, 'bool backlight', 'backlight', 'ON', frame.bool(101, true)],
  [screen, 'property of a gang', 'mode_l1', 'scene', frame.enum(18, 1)],
  [meter, 'switch without a gang', 'state', 'ON', frame.bool(1, true)],
  [meter, 'value backlight', 'backlight', 40, frame.value(14, 40)],
  [meter, 'scaled value', 'offset', 23.5, frame.value(9, 235)],
  [meter, 'negative scaled value', 'offset', -1.1, frame.value(9, -11)],
  [meter, 'string', 'note', 'Hello', frame.string(12, 'Hello')],
  [meter, 'enum by index', 'indicator', 'off', frame.enum(13, 2)],
  [cover, 'cover OPEN', 'state', 'OPEN', frame.enum(1, 0)],
  [cover, 'cover STOP', 'state', 'STOP', frame.enum(1, 1)],
  [cover, 'cover CLOSE', 'state', 'CLOSE', frame.enum(1, 2)],
];

for (const [device, what, property, value, dp] of BOTH_WAYS) {
  test(`${what}: set and report ${property}`, async () => {
    assert.deepEqual(await device.set({[property]: value}), [dp]);
    assert.deepEqual(await device.report(dp), {[property]: value});
  });
}

const REPORTS = [
  [screen, frame.enum(1, 0), {action: 'scene_1'}],
  [screen, frame.bool(2, true), {action: 'scene_2'}],
  [meter, frame.value(17, 1050), {energy: 10.5}],
  [meter, frame.value(18, 1234), {current: 1234}],
  [meter, frame.value(19, 1234), {power: 123.4}],
  [meter, frame.value(20, 235), {voltage: 23.5}],
  [meter, frame.bool(11, true), {online: 'ON'}],
];

for (const [device, dp, state] of REPORTS) {
  test(`a report of DP ${dp.dp} gives ${JSON.stringify(state)}`, async () => {
    assert.deepEqual(await device.report(dp), state);
  });
}

test('a cover position is set on the writable DP, though the report-only DP is listed first', async () => {
  assert.deepEqual(await cover.set({position: 40}), [frame.value(3, 40)]);
});

test('a report on either cover position DP updates position, and state with it', async () => {
  assert.deepEqual(await cover.report(frame.value(2, 75)), {position: 75, state: 'OPEN'});
  assert.deepEqual(await cover.report(frame.value(3, 0)), {position: 0, state: 'CLOSE'});
});

test('a write-only cover target still reports position', async () => {
  const spec = structuredClone(coverSpec);
  spec.datapoints[2].access = 'wo';
  const device = await open(spec);
  assert.deepEqual(await device.set({position: 40}), [frame.value(3, 40)]);
  assert.equal((await device.report(frame.value(3, 40))).position, 40);
});

test('a write-only DP can be set and has no state after a report', async () => {
  assert.deepEqual(await meter.set({restart: 'ON'}), [frame.bool(10, true)]);
  assert.deepEqual(await meter.report(frame.bool(10, true)), {});
});

test('setting a read-only DP sends nothing', async () => {
  const device = deviceFor(await readSpec('example-meter'));
  await assert.rejects(set(meter.definition, device, {online: 'ON'}), /No datapoint defined for 'online'/);
  assert.deepEqual(device.endpoints[0].calls, []);
});

test('a DP the spec does not list, or cannot support yet, is ignored', async () => {
  const dps = [frame.bool(24, true), frame.value(250, 7), frame.raw(111, [1]), frame.raw(112, [1])];
  assert.deepEqual(await screen.report(...dps), {state_l1: 'ON'});
});

test('a label that is too long sends no frame', async () => {
  const device = deviceFor(await readSpec('example-screen'));
  await assert.rejects(set(screen.definition, device, {name_l1: '灯灯a'}), {
    message: 'The label "灯灯a" is too long: this device allows 6 bytes.',
  });
  assert.deepEqual(device.endpoints[0].calls, []);
});

test('a text DP refuses a character it would otherwise corrupt', async () => {
  const device = deviceFor(await readSpec('example-meter'));
  await assert.rejects(set(meter.definition, device, {note: '灯'}), /"灯" has a character DP 12 \(note\) cannot carry/);
  assert.deepEqual(device.endpoints[0].calls, []);
});

/** Every expose by its property, with the fields a developer chose in the spec. */
function shape(definition) {
  const fields = ({type, name, access, endpoint, unit, value_min, value_max, value_step, values}) =>
    Object.fromEntries(
      Object.entries({type, name, access, endpoint, unit, value_min, value_max, value_step, values})
        .filter(([, value]) => value !== undefined),
    );
  return Object.fromEntries(
    definition.exposes.flatMap((expose) => expose.features ?? [expose]).map((expose) => [expose.property, fields(expose)]),
  );
}

test('a screen switch exposes its gangs as endpoints, and nothing for icon, raw and bitmap', () => {
  const {definition, device} = screen;
  const binary = {type: 'binary', access: ea.STATE_SET};
  const text = {type: 'text', access: ea.STATE_SET};
  assert.deepEqual(shape(definition), {
    mode_l1: {type: 'enum', name: 'mode', access: ea.STATE_SET, endpoint: 'l1', values: ['switch', 'scene']},
    state_l1: {...binary, name: 'state', endpoint: 'l1'},
    state_l2: {...binary, name: 'state', endpoint: 'l2'},
    backlight: {...binary, name: 'backlight'},
    name_l1: {...text, name: 'name', endpoint: 'l1'},
    name_l2: {...text, name: 'name', endpoint: 'l2'},
    scene_name_l1: {...text, name: 'scene_name', endpoint: 'l1'},
    action: {type: 'enum', name: 'action', access: ea.STATE, values: ['scene_1', 'scene_2']},
  });
  assert.deepEqual(definition.endpoint(device), {l1: 1, l2: 1});
  assert.equal(definition.meta.multiEndpoint, true);
});

test('a plug exposes scaled limits, units and access', () => {
  const measurement = {type: 'numeric', access: ea.STATE};
  assert.deepEqual(shape(meter.definition), {
    state: {type: 'binary', name: 'state', access: ea.STATE_SET},
    offset: {type: 'numeric', name: 'offset', access: ea.STATE_SET, unit: 's', value_min: -5, value_max: 50, value_step: 0.1},
    restart: {type: 'binary', name: 'restart', access: ea.SET},
    online: {type: 'binary', name: 'online', access: ea.STATE},
    note: {type: 'text', name: 'note', access: ea.STATE_SET},
    indicator: {type: 'enum', name: 'indicator', access: ea.STATE_SET, values: ['status', 'position', 'off']},
    backlight: {type: 'numeric', name: 'backlight', access: ea.STATE_SET, unit: '%', value_min: 0, value_max: 100, value_step: 1},
    // Home Assistant's energy dashboard knows kWh, not Tuya's kW·h.
    energy: {...measurement, name: 'energy', unit: 'kWh'},
    current: {...measurement, name: 'current', unit: 'mA'},
    power: {...measurement, name: 'power', unit: 'W'},
    voltage: {...measurement, name: 'voltage', unit: 'V'},
  });
  assert.equal(meter.definition.endpoint, undefined);
});

test('a cover exposes only what its DPs can do', async () => {
  const access = async (...ids) => {
    const spec = {...coverSpec, datapoints: coverSpec.datapoints.filter(({id}) => ids.includes(id))};
    const {definition} = await open(spec);
    assert.deepEqual(definition.exposes.map(({type}) => type), ['cover']);
    return Object.fromEntries(definition.exposes[0].features.map((feature) => [feature.name, feature.access]));
  };
  assert.deepEqual(await access(1, 2, 3), {state: ea.STATE_SET, position: ea.STATE_SET});
  assert.deepEqual(await access(1), {state: ea.STATE_SET});
  assert.deepEqual(await access(2), {state: ea.STATE, position: ea.STATE});
});

test('a spec gives the vendor, model, fingerprint and description', async () => {
  const spec = await readSpec('example-meter');
  const definition = defineTuyaDevice(spec);
  assert.equal(definition.vendor, 'Maxsen');
  assert.equal(definition.model, 'example-meter');
  assert.deepEqual(definition.fingerprint, [{modelID: 'TS0601', manufacturerName: '_TZE200_maxsenex_b'}]);
  assert.equal(definition.description, 'Example metering plug');
  assert.equal(defineTuyaDevice(spec, {description: 'Metering plug'}).description, 'Metering plug');
});

test('options add to what the spec gives and never replace it', async () => {
  const extra = {isModernExtend: true, exposes: [e.battery()]};
  const device = await open(await readSpec('example-meter'), {
    exposes: [e.humidity()],
    extend: [extra],
    datapoints: [[30, 'humidity', valueConverter.raw], [20, 'other', valueConverter.raw]],
  });
  const properties = device.definition.exposes.map(({property}) => property);
  for (const property of ['power', 'humidity', 'battery']) assert.ok(properties.includes(property), property);
  assert.deepEqual(await device.report(frame.value(30, 55), frame.value(20, 235)), {humidity: 55, voltage: 23.5});
});

test('a spec with a problem is refused', async () => {
  const spec = {...(await readSpec('example-meter')), model: ''};
  assert.throws(() => defineTuyaDevice(spec), SpecError);
});

test('a role on a DP it does not fit is refused, every problem at once', () => {
  const spec = structuredClone(coverSpec);
  spec.datapoints[0].values = ['up', 'stop', 'down'];
  Object.assign(spec.datapoints[1], {type: 'bool'});
  spec.datapoints.push({id: 4, code: 'power', name: 'Power', type: 'string', access: 'ro', role: 'power'});
  assert.throws(() => defineTuyaDevice(spec), (error) => {
    assert.ok(error instanceof SpecError, error.stack);
    assert.deepEqual(error.problems, [
      "DP 1 (control) has role cover_control and needs the values open, stop and close. Name them so, in the DP's own order.",
      'DP 2 (percent_state) has role cover_position, which needs a DP of type value, not bool.',
      'DP 4 (power) has role power, which needs a DP of type value, not string.',
    ]);
    return true;
  });
});

test('two DPs that would share a property are refused', () => {
  const spec = structuredClone(coverSpec);
  spec.datapoints.push({id: 4, code: 'state', name: 'State', type: 'bool', access: 'ro'});
  assert.throws(() => defineTuyaDevice(spec), {
    problems: ["DP 1 (control) and DP 4 (state) would both be the property 'state'. Give one another role or property."],
  });
});

test('a property that ZHC handles itself is refused, since a set would never reach the DP', () => {
  // ZHC puts its own converters first: a plain 'reset' would send the Zigbee factory reset command.
  const ownKeys = meter.definition.toZigbee.flatMap(({key}) => key ?? []);
  assert.ok(ownKeys.includes('reset'));
  const spec = structuredClone(coverSpec);
  spec.datapoints = ownKeys.map((code, index) => ({id: index + 1, code, name: code, type: 'bool', access: 'rw'}));
  assert.throws(() => defineTuyaDevice(spec), {
    problems: ownKeys.map(
      (key, index) =>
        `DP ${index + 1} (${key}) would be the property '${key}', which Zigbee2MQTT keeps for itself. ` +
        'Give the DP another property.',
    ),
  });
  spec.datapoints = [{...spec.datapoints[0], property: 'renamed'}];
  assert.doesNotThrow(() => defineTuyaDevice(spec));
});
