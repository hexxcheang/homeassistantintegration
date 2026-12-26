import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {dependsOnName, findUpstream} from '../scripts/check-upstream.mjs';
import './harness.mjs'; // quiets the library

const CLI = fileURLToPath(new URL('../scripts/check-upstream.mjs', import.meta.url));
const run = (...args) =>
  new Promise((done) => {
    execFile(process.execPath, [CLI, ...args], (error, stdout, stderr) => done({code: error?.code ?? 0, stdout, stderr}));
  });

const NOT_UPSTREAM = 'Not in zigbee-herdsman-converters 26.139.0. Write a new definition.\n';
const M8PRO = 'Already supported upstream as Tuya M8Pro (4 gang switch with LCD). Take the branded-reuse path.\n';

const folders = [];
after(() => Promise.all(folders.map((folder) => rm(folder, {recursive: true, force: true}))));

/** A kit folder that holds only the spec of the model 'demo'. */
async function kit(changes = {}) {
  const root = await mkdtemp(join(tmpdir(), 'maxsen-upstream-'));
  folders.push(root);
  const spec = {
    schema: 1, model: 'demo', name: 'Demo', fictional: false, tuyaProductId: null, zigbeeModel: 'TS0601',
    manufacturerNames: ['_TZE284_atuj3i0w'], fingerprintPlaceholder: false,
    datapoints: [{id: 1, code: 'switch_1', name: 'Switch', type: 'bool', access: 'rw'}],
    ...changes,
  };
  await mkdir(join(root, 'datapoints'));
  await writeFile(join(root, 'datapoints', 'demo.json'), JSON.stringify(spec));
  return root;
}

test('finds an upstream definition by its fingerprint', async () => {
  const {vendor, model, description, exposes} = await findUpstream('TS0601', '_TZE284_atuj3i0w');
  assert.deepEqual({vendor, model, description}, {vendor: 'Tuya', model: 'M8Pro', description: '4 gang switch with LCD'});
  assert.ok(exposes.includes('state_l1'), exposes.join(', '));
  assert.equal(new Set(exposes).size, exposes.length);
});

test('a fingerprint sold under another brand gives that brand', async () => {
  const {vendor, model, exposes} = await findUpstream('TS011F', '_TZ3008_xvfd3nkp');
  assert.deepEqual({vendor, model}, {vendor: 'EIGHTREE', model: 'EIGHTREE Socket'});
  for (const property of ['state', 'power', 'energy']) assert.ok(exposes.includes(property), exposes.join(', '));
});

const CASE_HINT = (name) =>
  `The library has ${name}, which differs from this device only in letter case. Compare both names with what ` +
  'Zigbee2MQTT shows for the device, and run this check again if one was wrong.\n';

test('a name that differs from a library name only in letter case is pointed out', async () => {
  const none = 'Not in zigbee-herdsman-converters 26.139.0 under this name.\n';
  for (const args of [['TS0601', '_tze284_ATUJ3I0W'], ['ts0601', '_TZE284_atuj3i0w']]) {
    assert.deepEqual(await run(...args), {code: 0, stdout: none + CASE_HINT('TS0601 _TZE284_atuj3i0w'), stderr: ''});
  }
  const root = await kit({manufacturerNames: ['_TZE284_ATUJ3I0W']});
  assert.equal((await run('--model', 'demo', '--root', root)).stdout, none + CASE_HINT('TS0601 _TZE284_atuj3i0w'));

  // Upstream takes any TS011F as a plain plug, so the wrong name finds an answer, but not the right one.
  const plug = await kit({zigbeeModel: 'TS011F', manufacturerNames: ['_TZ3008_XVFD3NKP']});
  const {stdout} = await run('--model', 'demo', '--root', plug);
  assert.ok(stdout.includes(`\n${CASE_HINT('TS011F _TZ3008_xvfd3nkp')}Do this next:\n`), stdout);
  assert.doesNotMatch((await run('TS0601', '_TZE284_atuj3i0w')).stdout, /letter case/);
});

const CHOOSE =
  "Which one applies depends on the device's firmware. " +
  'Pair the device and use the model Zigbee2MQTT shows for it before you choose.\n';
const named = ({vendor, model}) => `${vendor} ${model}`;

test('a device whose definition depends on its firmware gets every alternative and no single answer', async () => {
  for (const [name, reporting, polling] of [
    ['_TZ3000_maxsenreal', 'Tuya TS011F_plug_1', 'Tuya TS011F_plug_3'],
    ['_TZ3000_okaz9tjs', 'Elivco LSPA9', 'Girier JR-ZPM03'],
    ['_TZ3000_2uollq9d', 'BSEED TS011F_plug_1_2', 'BSEED TS011F_plug_3_1'],
    ['_TZ3000_cjrngdr3', 'MatSee Plus PJ-MINI-ZSW01', 'Tuya TS011F_plug_3'],
  ]) {
    const found = await findUpstream('TS011F', name);
    assert.deepEqual(Object.keys(found), ['alternatives'], name);
    assert.deepEqual(found.alternatives.map(named), [reporting, polling], name);
    assert.equal(found.alternatives[0].when, 'otherwise');
    assert.match(found.alternatives[1].when, /^application version .*\b160\b/);
    for (const {exposes} of found.alternatives) assert.ok(exposes.includes('power'));
  }
});

test('the command line lists the alternatives, for an unlisted name and for a listed one', async () => {
  const unlisted = await run('TS011F', '_TZ3000_maxsenreal');
  assert.deepEqual(unlisted, {
    code: 0,
    stdout:
      'zigbee-herdsman-converters 26.139.0 has more than one answer for this device:\n' +
      '- Tuya TS011F_plug_1 (Smart plug (with power monitoring)): otherwise\n' +
      '- Tuya TS011F_plug_3 (Smart plug (with power monitoring by polling)): ' +
      'application version 160, 100, 69, 68, 65 or 64\n' +
      CHOOSE,
    stderr: '',
  });
  const {code, stdout} = await run('TS011F', '_TZ3000_okaz9tjs');
  assert.equal(code, 0);
  assert.match(stdout, /^- Elivco LSPA9 .*: otherwise\n- Girier JR-ZPM03 .*: application version /m);
  assert.ok(stdout.endsWith(CHOOSE));
});

test('--model with alternatives asks for the choice, and is done once the spec has one of them', async () => {
  const plug = {zigbeeModel: 'TS011F', manufacturerNames: ['_TZ3000_maxsenreal']};
  const {stdout} = await run('--model', 'demo', '--root', await kit(plug));
  assert.ok(stdout.includes(`${CHOOSE}Do this next:\n`), stdout);
  assert.ok(stdout.includes('"reuse": {"vendor": "<vendor>", "model": "<model>"},'), stdout);

  const chosen = await kit({...plug, reuse: {vendor: 'Tuya', model: 'TS011F_plug_3'}});
  const done = await run('--model', 'demo', '--root', chosen);
  assert.ok(done.stdout.endsWith(`${CHOOSE}The spec has chosen Tuya TS011F_plug_3.\n`), done.stdout);

  const wrong = await kit({...plug, reuse: {vendor: 'Nobody', model: 'Nothing'}});
  assert.match((await run('--model', 'demo', '--root', wrong)).stdout, /Do this next:/);
});

test('says when library code depends on the upstream model name, and then gives no steps', async () => {
  const warning =
    'The library has code that depends on this device being called QT06_2; under a Maxsen name that code will not run. ' +
    'Report this device for manual handling.\n';
  const {code, stdout} = await run('TS0601', '_TZE200_a7sghmms');
  assert.equal(code, 0);
  assert.match(stdout, /^Already supported upstream as GIEX QT06_2 /);
  assert.ok(stdout.endsWith(warning), stdout);
  const root = await kit({manufacturerNames: ['_TZE200_a7sghmms']});
  assert.equal((await run('--model', 'demo', '--root', root)).stdout, stdout);
});

test('finds code that depends on a model name, and not mere definitions of it', async () => {
  for (const model of ['QT06_1', 'QT06_2', 'BAC-002-ALZB', 'ZB-WB01', 'SIRZB-110']) {
    assert.equal(await dependsOnName(model), true, model);
  }
  for (const model of ['M8Pro', 'TS011F_plug_1', 'TS011F_plug_3', 'EIGHTREE Socket', 'GX02', 'TS0041']) {
    assert.equal(await dependsOnName(model), false, model);
  }
});

test('a converter object named after a model is not code that depends on it', async () => {
  for (const model of ['TS0222', 'SA12IZL', 'ZVG1']) assert.equal(await dependsOnName(model), false, model);
  const {stdout} = await run('TS0222', '_TYZB01_4mdqxxnn');
  assert.match(stdout, /^Already supported upstream as /);
  assert.doesNotMatch(stdout, /manual handling/);
});

test('finds nothing for an unknown fingerprint', async () => {
  assert.equal(await findUpstream('TS0601', '_TZE200_maxsenex1'), null);
});

test('the command line answers for a Zigbee model and a manufacturer name', async () => {
  assert.deepEqual(await run('TS0601', '_TZE284_atuj3i0w'), {code: 0, stdout: M8PRO, stderr: ''});
  assert.deepEqual(await run('TS0601', '_TZE200_maxsenex1'), {code: 0, stdout: NOT_UPSTREAM, stderr: ''});
});

test('a standard-cluster device that is not upstream is for manual handling', async () => {
  const stdout =
    'Not in zigbee-herdsman-converters 26.139.0. This is a standard-cluster device (Zigbee model TS9999), which this kit ' +
    'does not define. Report it for manual handling.\n';
  assert.deepEqual(await run('TS9999', '_TZ3000_maxsenreal'), {code: 0, stdout, stderr: ''});
  const root = await kit({zigbeeModel: 'TS9999', manufacturerNames: ['_TZ3000_maxsenreal']});
  assert.deepEqual(await run('--model', 'demo', '--root', root), {code: 0, stdout, stderr: ''});
});

test('--model reads the spec, and says what to do next for a supported device', async () => {
  const root = await kit();
  const {code, stdout, stderr} = await run('--model', 'demo', '--root', root);
  assert.deepEqual({code, stderr}, {code: 0, stderr: ''});
  assert.equal(
    stdout,
    `${M8PRO}` +
      'Do this next:\n' +
      '1. Add this line to datapoints/demo.json:\n' +
      '   "reuse": {"vendor": "Tuya", "model": "M8Pro"},\n' +
      '2. Replace everything in src/devices/demo.mjs with:\n' +
      "   import spec from '../../datapoints/demo.json' with {type: 'json'};\n" +
      "   import {brandedReuse} from '../lib/reuse.mjs';\n\n" +
      '   export default await brandedReuse(spec);\n',
  );
});

test('--model also asks to clear open questions, which would stop the build', async () => {
  const root = await kit({openQuestions: ['Is DP 1 the switch?']});
  assert.match((await run('--model', 'demo', '--root', root)).stdout, /\n3\. Delete "openQuestions" from datapoints\/demo\.json/);
});

test('--model gives no next steps when they are done, or when there is nothing upstream', async () => {
  const done = await kit({reuse: {vendor: 'Tuya', model: 'M8Pro'}});
  assert.equal((await run('--model', 'demo', '--root', done)).stdout, M8PRO);
  // A newer export can bring questions back into the spec of a reused device.
  const asked = await kit({reuse: {vendor: 'Tuya', model: 'M8Pro'}, openQuestions: ['Is DP 1 the switch?']});
  assert.equal(
    (await run('--model', 'demo', '--root', asked)).stdout,
    `${M8PRO}Delete "openQuestions" from datapoints/demo.json: a reused device does not need them answered.\n`,
  );
  const unknown = await kit({manufacturerNames: ['_TZE200_maxsenex1']});
  assert.deepEqual(await run('--model', 'demo', '--root', unknown), {code: 0, stdout: NOT_UPSTREAM, stderr: ''});
});

test('manufacturer names that lead to different answers are listed, with nothing to paste', async () => {
  const root = await kit({manufacturerNames: ['_TZE284_atuj3i0w', '_TZE200_maxsenex1']});
  const {code, stdout} = await run('--model', 'demo', '--root', root);
  assert.equal(code, 0);
  assert.equal(
    stdout,
    `TS0601 _TZE284_atuj3i0w: ${M8PRO}TS0601 _TZE200_maxsenex1: ${NOT_UPSTREAM}` +
      'The manufacturer names of demo do not lead to one answer. Give each group its own model and spec.\n',
  );
});

test('a placeholder fingerprint is never called "not upstream"', async () => {
  const root = await kit({manufacturerNames: ['_TZE200_placeholder'], fingerprintPlaceholder: true});
  const {code, stdout, stderr} = await run('--model', 'demo', '--root', root);
  assert.equal(code, 2);
  assert.equal(
    stdout + stderr,
    'demo has a placeholder fingerprint, so this check means nothing yet. ' +
      'Run it again when the real fingerprint is known.\n',
  );
});

test('the placeholder manufacturer name given directly is refused the same way', async () => {
  assert.deepEqual(await run('TS0601', '_TZE200_placeholder'), {
    code: 2,
    stdout: '',
    stderr:
      'TS0601 _TZE200_placeholder has a placeholder fingerprint, so this check means nothing yet. ' +
      'Run it again when the real fingerprint is known.\n',
  });
});

test('the command line refuses bad arguments and specs in plain sentences', async () => {
  const root = await kit({schema: 2});
  const cases = [
    [[], /Usage: npm run check-upstream/],
    [['TS0601'], /Usage: npm run check-upstream/],
    [['TS0601', '_TZE284_atuj3i0w', '--model', 'demo'], /Usage: npm run check-upstream/],
    [['--colour'], /--colour/],
    [['--model', '../demo'], /model name '\.\.\/demo'/],
    [['--model', 'missing', '--root', root], /Cannot use datapoints\/missing\.json/],
    [['--model', 'demo', '--root', root], /Set "schema" to 1/],
  ];
  for (const [args, message] of cases) {
    const {code, stderr} = await run(...args);
    assert.equal(code, 1);
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /^\s+at |node:internal/m);
  }
});

test('npm runs the check', async () => {
  const {scripts} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts['check-upstream'], 'node scripts/check-upstream.mjs');
});
