import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildConverters} from '../scripts/build.mjs';
import {frame, loadConverter, mockDevice, resolve, set, withDefinitions} from './harness.mjs';
import {UNUSABLE} from './fixtures/unusable-datapoints.mjs';

const KIT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(KIT, 'scripts/build.mjs');
const FIRST_LINE =
  '// Maxsen example-screen — built from datapoints/example-screen.json. Do not edit; run npm run build.';

const folders = [];
after(() => Promise.all(folders.map((folder) => rm(folder, {recursive: true, force: true}))));

const source = (model, extra = '') =>
  `${extra}import {defineTuyaDevice} from '../lib/define.mjs';\n` +
  `import spec from '../../datapoints/${model}.json' with {type: 'json'};\n` +
  'export default defineTuyaDevice(spec);\n';

/** A kit in a temporary folder with the real helpers and the given devices. */
async function kit(...models) {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-build-'));
  folders.push(root);
  await cp(join(KIT, 'src/lib'), join(root, 'src/lib'), {recursive: true});
  await mkdir(join(root, 'src/devices'));
  await mkdir(join(root, 'datapoints'));
  for (const model of models) {
    await cp(join(KIT, `tests/fixtures/specs/${model}.json`), join(root, `datapoints/${model}.json`));
    await writeFile(join(root, `src/devices/${model}.mjs`), source(model));
  }
  return root;
}

const build = (root, ...args) =>
  new Promise((done) => {
    execFile(process.execPath, [CLI, '--root', root, ...args], (error, stdout, stderr) =>
      done({code: error?.code ?? 0, stdout, stderr}));
  });

async function editSpec(root, model, change) {
  const file = join(root, `datapoints/${model}.json`);
  const spec = JSON.parse(await readFile(file, 'utf8'));
  change(spec);
  await writeFile(file, JSON.stringify(spec));
}

const converters = (root) => readdir(join(root, 'converters')).catch(() => []);

test('builds one file that loads on its own and works', async () => {
  const root = await kit('example-screen');
  assert.deepEqual(await build(root), {code: 0, stdout: 'Wrote converters/example-screen.mjs\n', stderr: ''});

  const file = join(root, 'converters/example-screen.mjs');
  const text = await readFile(file, 'utf8');
  assert.equal(text.split('\n')[0], FIRST_LINE);
  assert.doesNotMatch(text, /from ['"]\.|from "\.\.\//);
  assert.ok(!text.includes(root), 'The file names the folder it was built in.');

  const defs = await loadConverter(file);
  const device = mockDevice({modelID: 'TS0601', manufacturerName: '_TZE200_maxsenex_a'});
  const definition = await withDefinitions(defs, () => resolve(device));
  assert.equal(definition.vendor, 'Maxsen');
  assert.deepEqual(await set(definition, device, {name_l1: 'Hi'}), [frame.string(103, '00480069')]);
});

test('--check names each converter that is out of date and writes nothing', async () => {
  const root = await kit('example-screen', 'example-meter');
  const missing = await build(root, '--check');
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /example-meter/);
  assert.match(missing.stderr, /example-screen/);
  assert.deepEqual(await converters(root), []);

  await build(root);
  assert.equal((await build(root, '--check')).code, 0);

  const file = join(root, 'converters/example-screen.mjs');
  const before = await readFile(file, 'utf8');
  await editSpec(root, 'example-screen', (spec) => { spec.name = 'Another name'; });
  const changed = await build(root, '--check');
  assert.equal(changed.code, 1);
  assert.equal(changed.stderr, 'converters/example-screen.mjs is out of date. Run npm run build.\n');
  assert.equal(await readFile(file, 'utf8'), before);

  await build(root);
  assert.equal((await build(root, '--check')).code, 0);
});

test('--check names a converter whose source is gone', async () => {
  const root = await kit('example-screen', 'example-meter');
  await build(root);
  await rm(join(root, 'src/devices/example-meter.mjs'));
  const {code, stderr} = await build(root, '--check');
  assert.equal(code, 1);
  assert.equal(stderr, 'converters/example-meter.mjs has no source in src/devices. Delete it, or restore its source.\n');
});

test('a placeholder fingerprint prints a warning', async () => {
  const root = await kit('example-screen');
  await editSpec(root, 'example-screen', (spec) => { spec.fingerprintPlaceholder = true; });
  const {code, stderr} = await build(root);
  assert.equal(code, 0);
  assert.equal(stderr, 'Warning: example-screen has a placeholder fingerprint. Do not expect it to match the real device.\n');
});

test('a Zigbee model other than TS0601 prints a warning, unless the device is reused', async () => {
  const root = await kit('example-screen');
  await editSpec(root, 'example-screen', (spec) => { spec.zigbeeModel = 'TS011F'; });
  const {code, stderr} = await build(root);
  assert.equal(code, 0);
  assert.equal(
    stderr,
    'Warning: example-screen has Zigbee model TS011F, not TS0601. This kit defines only all-DP devices. ' +
      'Run npm run check-upstream -- --model example-screen.\n',
  );
  const {warnings} = await buildConverters({check: true, model: 'example-reuse-plug'});
  assert.deepEqual(warnings, []);
});

const ask = (...questions) => (spec) => { spec.openQuestions = questions; };

test('a device with open questions is skipped, and the others are built', async () => {
  const root = await kit('example-meter', 'example-screen');
  await editSpec(root, 'example-screen', ask('Is DP 1 a scene?', 'What is DP 2?'));
  const skipped = 'Skipped example-screen: 2 open questions in datapoints/example-screen.json.\n';
  assert.deepEqual(await build(root), {code: 0, stdout: `${skipped}Wrote converters/example-meter.mjs\n`, stderr: ''});
  assert.deepEqual(await converters(root), ['example-meter.mjs']);
  assert.deepEqual(await build(root, '--check'), {
    code: 0, stdout: `${skipped}Every other converter is up to date.\n`, stderr: '',
  });

  await editSpec(root, 'example-screen', ask('Is DP 1 a scene?'));
  assert.match((await build(root)).stdout, /^Skipped example-screen: 1 open question in /);
  await editSpec(root, 'example-screen', ask());
  assert.equal((await build(root)).stdout, 'Wrote converters/example-meter.mjs\nWrote converters/example-screen.mjs\n');
});

test('when every device is skipped, the build says only that', async () => {
  const root = await kit('example-screen');
  await editSpec(root, 'example-screen', ask('Is DP 1 a scene?'));
  assert.deepEqual(await build(root), {
    code: 0, stdout: 'Skipped example-screen: 1 open question in datapoints/example-screen.json.\n', stderr: '',
  });
});

test('--check still finds another device out of date beside a skipped one', async () => {
  const root = await kit('example-meter', 'example-screen');
  await editSpec(root, 'example-screen', ask('Is DP 1 a scene?'));
  const {code, stderr} = await build(root, '--check');
  assert.equal(code, 1);
  assert.equal(stderr, 'converters/example-meter.mjs is out of date. Run npm run build.\n');
});

test('an invalid spec with open questions still stops the whole run', async () => {
  const root = await kit('example-meter', 'example-screen');
  await editSpec(root, 'example-screen', (spec) => { spec.openQuestions = ['Is DP 1 a scene?']; spec.schema = 2; });
  const {code, stderr} = await build(root);
  assert.equal(code, 1);
  assert.match(stderr, /^The spec for example-screen has 1 problem:/);
  assert.deepEqual(await converters(root), []);
});

test('a skipped device is named also when another one fails', async () => {
  const root = await kit('example-meter', 'example-screen');
  await editSpec(root, 'example-meter', ask('Is DP 1 a scene?'));
  await editSpec(root, 'example-screen', (spec) => { spec.schema = 2; });
  const {code, stdout, stderr} = await build(root);
  assert.equal(code, 1);
  assert.equal(stdout, 'Skipped example-meter: 1 open question in datapoints/example-meter.json.\n');
  assert.match(stderr, /^The spec for example-screen has 1 problem:/);
});

test('--model builds one device, and lists its questions when it has any', async () => {
  const root = await kit('example-meter', 'example-screen');
  await editSpec(root, 'example-screen', ask('Is DP 1 a scene?', 'What is DP 2?'));
  assert.deepEqual(await build(root, '--model', 'example-meter'), {
    code: 0, stdout: 'Wrote converters/example-meter.mjs\n', stderr: '',
  });
  assert.deepEqual(await build(root, '--model', 'example-meter', '--check'), {
    code: 0, stdout: 'converters/example-meter.mjs is up to date.\n', stderr: '',
  });
  assert.deepEqual(await build(root, '--model', 'example-screen'), {
    code: 1,
    stdout: '',
    stderr:
      'example-screen has 2 open questions in datapoints/example-screen.json. ' +
      'Answer each one, then delete it from openQuestions.\n- Is DP 1 a scene?\n- What is DP 2?\n',
  });
  assert.deepEqual(await converters(root), ['example-meter.mjs']);
  assert.match((await build(root, '--model', 'nothing')).stderr, /^There is no src\/devices\/nothing\.mjs\./);
  assert.match((await build(root, '--model', '../x')).stderr, /model name '\.\.\/x'/);
});

test('a converter that does not load fails the build, and nothing is written', async () => {
  const reuse = "import {brandedReuse} from '../lib/reuse.mjs';\n" +
    "import spec from '../../datapoints/example-screen.json' with {type: 'json'};\nexport default await brandedReuse(spec);\n";
  const file = (root) => join(root, 'src/devices/example-screen.mjs');
  const cases = [
    [(root) => writeFile(file(root), reuse), /example-screen has no "reuse" in its spec/],
    [(root) => editSpec(root, 'example-screen', (spec) => { spec.reuse = {vendor: 'Tuya', model: 'M8Pro'}; }), /example-screen has "reuse" in its spec\. Use brandedReuse/],
    [(root) => writeFile(file(root), source('example-screen').replace('export default ', '')), /has no default export/],
  ];
  for (const [spoil, reason] of cases) {
    const root = await kit('example-meter', 'example-screen');
    await spoil(root);
    for (const args of [[], ['--check'], ['--model', 'example-screen']]) {
      const {code, stderr} = await build(root, ...args);
      assert.equal(code, 1);
      assert.match(stderr, /^converters\/example-screen\.mjs would not load in Zigbee2MQTT: /);
      assert.match(stderr, reason);
      assert.doesNotMatch(stderr, /^\s+at |maxsen-converter-/m);
      assert.deepEqual(await converters(root), []);
    }
  }
});

test('an import of any other package fails the build, installed or not, and nothing is written', async () => {
  // semver is in the kit's node_modules; esbuild would bundle or leave it without a word. A built-in needs its
  // node: prefix, and the prefix alone makes nothing a built-in.
  for (const name of ['semver', 'not-a-package', 'fs', 'node:not-a-module']) {
    const root = await kit('example-meter', 'example-screen');
    await writeFile(join(root, 'src/devices/example-screen.mjs'), source('example-screen', `import used from '${name}';\nexport {used};\n`));
    const {code, stderr} = await build(root);
    assert.equal(code, 1);
    assert.equal(
      stderr,
      `converters/example-screen.mjs would import '${name}'. ` +
        'A converter may import only zigbee-herdsman-converters and node: built-ins. Remove that import from its source.\n',
    );
    assert.deepEqual(await converters(root), []);
  }
});

test('a node: built-in and a library path are allowed', async () => {
  const root = await kit('example-screen');
  const extra = "import 'node:fs';\nimport 'zigbee-herdsman-converters/lib/utils';\n";
  await writeFile(join(root, 'src/devices/example-screen.mjs'), source('example-screen', extra));
  assert.deepEqual(await build(root), {code: 0, stdout: 'Wrote converters/example-screen.mjs\n', stderr: ''});
});

test('a source that cannot be built is a plain message', async () => {
  const cases = [
    [(root) => writeFile(join(root, 'src/devices/example-screen.mjs'), 'export default ;'), /^src\/devices\/example-screen\.mjs cannot be built: /],
    [(root) => rm(join(root, 'datapoints/example-screen.json')), /^Cannot read datapoints\/example-screen\.json/],
    [(root) => writeFile(join(root, 'datapoints/example-screen.json'), '{'), /^datapoints\/example-screen\.json is not valid JSON/],
    [(root) => writeFile(join(root, 'datapoints/example-screen.json'), 'null'), /^datapoints\/example-screen\.json does not hold a spec: it must be one JSON object\./],
    [(root) => writeFile(join(root, 'datapoints/example-screen.json'), '[]'), /^datapoints\/example-screen\.json does not hold a spec/],
    [(root) => editSpec(root, 'example-screen', (spec) => { spec.schema = 2; }), /^The spec for example-screen has 1 problem:/],
    [(root) => editSpec(root, 'example-screen', (spec) => { spec.model = 'example-other'; }), /is for the model example-other/],
    [(root) => writeFile(join(root, 'src/devices/example-screen.mjs'), source('example-meter')), /does not import datapoints\/example-screen\.json/],
  ];
  for (const [spoil, message] of cases) {
    const root = await kit('example-meter', 'example-screen');
    await spoil(root);
    const {code, stderr} = await build(root);
    assert.equal(code, 1);
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /^\s+at /m);
    assert.deepEqual(await converters(root), []);
  }
});

test('a kit without devices has nothing to build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-build-'));
  folders.push(root);
  assert.deepEqual(await build(root), {code: 0, stdout: 'There are no devices in src/devices to build.\n', stderr: ''});
  assert.equal((await build(root, '--check')).code, 0);
});

for (const {what, datapoints, problem} of UNUSABLE) {
  test(`${what} fails the build and writes nothing`, async () => {
    const root = await kit('example-meter', 'example-screen');
    await editSpec(root, 'example-screen', (spec) => { spec.datapoints = datapoints; });
    assert.deepEqual(await build(root), {
      code: 1,
      stdout: '',
      stderr: `The spec for example-screen has 1 problem:\n- ${problem}\n`,
    });
    assert.deepEqual(await converters(root), []);
  });
}
