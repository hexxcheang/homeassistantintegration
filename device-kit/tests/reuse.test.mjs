import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import * as zhc from 'zigbee-herdsman-converters';
import library from 'zigbee-herdsman-converters/devices/tuya';
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';
import {brandedReuse, exposedProperties} from '../src/lib/reuse.mjs';
import {loadConverter, mockDevice, resolve, withDefinitions} from './harness.mjs';

const KIT = fileURLToPath(new URL('..', import.meta.url));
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

const converter = (root, model) => join(root, 'converters', `${model}.mjs`);

test('the shipped bundle, loaded again while it is registered, wraps the library definition and not itself', async () => {
  const file = converter(KIT, 'example-reuse-plug');
  const upstream = await zhc.findDefinition(deviceFor(plug));
  const first = await loadConverter(file);
  const [again] = await withDefinitions(first, () => loadConverter(file));
  for (const definition of [first[0], again]) {
    assert.equal(definition.extend.length, upstream.extend.length);
    assert.equal(definition.extend, upstream.extend);
    assert.equal(definition.configure, upstream.configure);
  }
});

test('the shipped file wraps the variant that reuse names, on first load and on reload', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-reuse-'));
  try {
    await cp(join(KIT, 'src/lib'), join(root, 'src/lib'), {recursive: true});
    for (const folder of ['src/devices', 'datapoints']) await mkdir(join(root, folder));
    const variants = {'plug-reporting': 'TS011F_plug_1', 'plug-polling': 'TS011F_plug_3'};
    for (const [model, variant] of Object.entries(variants)) {
      const spec = {...plug, model, manufacturerNames: ['_TZ3000_maxsenreal'], reuse: {vendor: 'Tuya', model: variant}};
      await writeFile(join(root, `datapoints/${model}.json`), JSON.stringify(spec));
      await writeFile(
        join(root, `src/devices/${model}.mjs`),
        `import spec from '../../datapoints/${model}.json' with {type: 'json'};\n` +
          "import {brandedReuse} from '../lib/reuse.mjs';\n\nexport default await brandedReuse(spec);\n",
      );
    }
    await promisify(execFile)(process.execPath, [join(KIT, 'scripts/build.mjs'), '--root', root]);

    for (const [model, variant] of Object.entries(variants)) {
      const upstream = library.definitions.find((definition) => definition.model === variant);
      const first = await loadConverter(converter(root, model));
      const [again] = await withDefinitions(first, () => loadConverter(converter(root, model)));
      for (const definition of [first[0], again]) {
        assert.equal(definition.model, model);
        assert.equal(definition.extend, upstream.extend, variant);
        assert.equal(definition.configure, upstream.configure, variant);
      }
    }
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('says what is wrong with a spec it cannot use', async () => {
  const cases = [
    [{reuse: undefined, fictional: false, datapoints: [{id: 1, code: 'a', name: 'A', type: 'bool', access: 'rw'}]}, /has no "reuse"/],
    [{schema: 2}, /Set "schema" to 1/],
    [{fingerprintPlaceholder: true}, /placeholder fingerprint/],
    [{reuse: {vendor: 'Nobody', model: 'Nothing'}}, /^Error: example-reuse-plug cannot reuse Nobody Nothing: .*TS011F.*datapoints\/example-reuse-plug\.json/],
    // Upstream has this device, but on another Zigbee model.
    [{reuse: {vendor: 'Tuya', model: 'M8Pro'}}, /cannot reuse Tuya M8Pro/],
    // A white label belongs to its own manufacturer names.
    [{reuse: {vendor: 'Nous', model: 'A1Z'}}, /cannot reuse Nous A1Z/],
  ];
  for (const [change, message] of cases) await assert.rejects(brandedReuse({...plug, ...change}), message);
});
