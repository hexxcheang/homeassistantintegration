// Whole faults, put into a copy of the kit and built: the device's own suite must find each of them.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, relative, sep} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildConverters} from '../scripts/build.mjs';

const KIT = fileURLToPath(new URL('..', import.meta.url));
const folders = [];
after(() => Promise.all(folders.map((folder) => rm(folder, {recursive: true, force: true}))));

/** Runs a device's suite in a copy of the kit, after `change` has edited its spec, its page or its files. */
async function suiteAfter(model, change) {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-suite-'));
  folders.push(root);
  await cp(KIT, root, {recursive: true, filter: (path) => relative(KIT, path).split(sep)[0] !== 'node_modules'});
  await symlink(join(KIT, 'node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');

  const edit = async (path, how) => {
    const file = join(root, path);
    await writeFile(file, how(await readFile(file, 'utf8')));
  };
  await change({
    root,
    page: (how) => edit(`docs/devices/${model}.md`, how),
    dp: (id, how) => edit(`datapoints/${model}.json`, (text) => {
      const spec = JSON.parse(text);
      how(spec.datapoints.find((dp) => dp.id === id));
      return JSON.stringify(spec);
    }),
  });
  await buildConverters({root, model});

  // Without this the inner run would report to this one instead of printing.
  const {NODE_TEST_CONTEXT: _, ...env} = process.env;
  const args = ['--test', '--test-reporter=tap', join(root, 'tests', `${model}.test.mjs`)];
  const {code, stdout} = await new Promise((done) => {
    execFile(process.execPath, args, {env}, (error, out) => done({code: error?.code ?? 0, stdout: out}));
  });
  return {code, stdout, failed: [...stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((match) => match[1])};
}

const RAW = 'the spec agrees with the raw export';
const PAGE = 'the docs page is filled in, with its status, table and checklist';

for (const [what, model, id, how, message] of [
  ['a wrong DP number', 'example-sw4-lcd', 108, (dp) => { dp.id = 118; }, /DP 118 \(scene_name_2\) has id 118; the export says 108\./],
  ['a wrong scale', 'example-plug-meter', 20, (dp) => { dp.scale = 0; }, /DP 20 \(cur_voltage\) has scale 0; the export says 1\./],
  ['a wrong enum order', 'example-sw4-lcd', 37, (dp) => { dp.values.reverse(); },
    /DP 37 \(indicator\) has values \[off, position, status\]; the export says \[status, position, off\]\./],
  ['a wrong type', 'example-sw4-lcd', 108, (dp) => Object.assign(dp, {type: 'raw', encoding: 'utf8-raw'}),
    /DP 108 \(scene_name_2\) has type raw; the export says string\./],
]) {
  test(`the suite finds ${what} in the spec`, async () => {
    const {failed, stdout} = await suiteAfter(model, ({dp}) => dp(id, how));
    assert.ok(failed.includes(`${model}: ${RAW}`), stdout);
    assert.match(stdout, message);
  });
}

test('a declared difference passes the suite', async () => {
  const {code, stdout} = await suiteAfter('example-plug-meter', ({dp}) =>
    dp(20, (voltage) => Object.assign(voltage, {scale: 0, differsFromExport: {scale: 'the plug reports whole volts'}})));
  assert.equal(code, 0, stdout);
});

test('a device without its raw export fails, and is told to add one', async () => {
  const {failed, stdout} = await suiteAfter('example-curtain', ({root}) => rm(join(root, 'datapoints/raw/example-curtain.json')));
  assert.deepEqual(failed, [`example-curtain: ${RAW}`]);
  assert.match(stdout, /There is no raw export of example-curtain\. Add it as datapoints\/raw\/example-curtain\.json or \.csv/);
});

test('the suite reads the docs page: a page without its checklist, or not filled in, fails', async () => {
  for (const [how, message] of [
    [(page) => page.replace(/^## Hardware checklist[\s\S]*/m, ''), /needs a section "## Hardware checklist"/],
    [(page) => `${page}\n<name>\n`, /still has the template's <name>/],
    [(page) => page.replace(/^.*\n/, ''), /must begin with/],
  ]) {
    const {failed, stdout} = await suiteAfter('example-curtain', ({page}) => page(how));
    assert.deepEqual(failed, [`example-curtain: ${PAGE}`]);
    assert.match(stdout, message);
  }
});
