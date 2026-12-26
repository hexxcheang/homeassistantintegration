// What the real Zigbee2MQTT must make of the converters. Started by run.mjs with an installed Zigbee2MQTT and an
// unused data folder: node tests/z2m/check.mjs <zigbee2mqtt folder> <data folder>
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startZigbee2MQTT} from './driver.mjs';

const KIT = fileURLToPath(new URL('../..', import.meta.url));
const DATATYPES = {bool: 1, value: 2, string: 3, enum: 4};
const TUYA_CLUSTERS = [0, 4, 5, 0xef00];
const PLUG_CLUSTERS = [0, 3, 4, 5, 6, 0x702, 0xb04, 0xe001];

const dp = (id, type, data) => ({dp: id, datatype: DATATYPES[type], data});
const number = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// One set and one report for each example, worked out by hand from its raw export. `asksTime` is the answer to a
// request for the time.
const CASES = {
  'example-sw4-lcd': {
    set: {name_l3: 'Dapur'},
    sends: dp(105, 'string', [...Buffer.from('00440061007000750072')]),
    report: [dp(25, 'bool', [1])],
    gives: {state_l2: 'ON'},
    asksTime: ['mcuSyncTime'],
  },
  'example-plug-meter': {
    set: {countdown: 60},
    sends: dp(9, 'value', number(60)),
    report: [dp(19, 'value', number(1234))],
    gives: {power: 123.4},
    asksTime: [],
  },
  'example-curtain': {
    set: {position: 40},
    sends: dp(2, 'value', number(40)),
    report: [dp(3, 'value', number(75))],
    gives: {position: 75, state: 'OPEN'},
    asksTime: [],
  },
  'example-reuse-plug': {
    set: {state: 'ON'},
    sendsCommand: 'genOnOff.on',
    reportsAttributes: ['genOnOff', {onOff: 0}],
    gives: {state: 'OFF'},
  },
};

/** The parts of `state` that `expected` names. */
const partOf = (state, expected) => Object.fromEntries(Object.keys(expected).map((key) => [key, state[key]]));

const [app, data] = process.argv.slice(2);
const files = (await readdir(join(KIT, 'converters'))).filter((name) => name.endsWith('.mjs')).sort();
const specs = await Promise.all(
  files.map(async (file) => JSON.parse(await readFile(join(KIT, 'datapoints', file.replace(/\.mjs$/, '.json')), 'utf8'))),
);
// A placeholder is no device's name, and two specs may share it: such a converter is only loaded.
const devices = specs.filter((spec) => !spec.fingerprintPlaceholder).flatMap((spec, i) =>
  spec.manufacturerNames.map((manufacturerName, j) => ({
    model: spec.model,
    name: `${spec.model}-${j + 1}`,
    ieeeAddr: `0x${((i + 1) * 256 + j).toString(16).padStart(16, '0')}`,
    zigbeeModel: spec.zigbeeModel,
    manufacturerName,
    clusters: spec.reuse ? PLUG_CLUSTERS : TUYA_CLUSTERS,
  })));

const z2m = await startZigbee2MQTT({app, data, converters: files.map((file) => join(KIT, 'converters', file)), devices});

let failures = 0;
async function check(what, how) {
  try {
    await how();
    console.log(`ok: ${what}`);
  } catch (error) {
    failures += 1;
    console.log(`FAILED: ${what}\n${error.message}`);
  }
}

await check(`Zigbee2MQTT loads ${files.join(', ')} without a complaint`, async () => {
  assert.deepEqual(z2m.problems(), []);
  // A file it cannot load gets ".invalid" added to its name.
  assert.deepEqual((await readdir(z2m.folder)).filter((name) => name !== 'node_modules').sort(), files);
  const loaded = z2m.logs.map(({text}) => String(text)).filter((text) => text.startsWith('Loaded external converter'));
  for (const file of files) assert.ok(loaded.some((text) => text.includes(file)), `${file} is not in the log as loaded`);
});

for (const {name, model, zigbeeModel, manufacturerName} of devices) {
  await check(`a ${zigbeeModel} from ${manufacturerName} is a Maxsen ${model}`, () => {
    const {definition} = z2m.device(name);
    assert.deepEqual([definition?.vendor, definition?.model, definition?.externalConverterName], ['Maxsen', model, `${model}.mjs`]);
  });
}

for (const {model} of specs.filter(({fictional}) => fictional)) {
  const example = CASES[model];
  const name = `${model}-1`;
  await check(`${model}: a set is sent and a report is read`, async () => {
    assert.ok(example, `Add a case for ${model} to tests/z2m/check.mjs.`);
    const {sent, problems} = await z2m.set(name, example.set);
    assert.deepEqual(problems, []);
    assert.equal(sent.length, 1);
    const [{cluster, command, payload}] = sent;
    if (example.sendsCommand) assert.equal(`${cluster}.${command}`, example.sendsCommand);
    else assert.deepEqual(payload.dpValues.map((each) => ({...each, data: [...each.data]})), [example.sends]);

    const report = await (example.report
      ? z2m.tuyaReport(name, example.report)
      : z2m.attributeReport(name, ...example.reportsAttributes));
    assert.deepEqual(report.problems, []);
    assert.deepEqual(partOf(report.state, example.gives), example.gives);
  });
  if (example?.asksTime) {
    await check(`${model}: a request for the time gets ${example.asksTime.length ? 'the time' : 'no answer'}`, async () => {
      assert.deepEqual((await z2m.timeRequest(name)).sent.map(({command}) => command), example.asksTime);
    });
  }
}

console.log(failures ? `${failures} failed.` : 'Every check passed in the real Zigbee2MQTT, with a simulated radio.');
// Zigbee2MQTT keeps timers that would hold this process open.
process.exit(failures ? 1 : 0);
