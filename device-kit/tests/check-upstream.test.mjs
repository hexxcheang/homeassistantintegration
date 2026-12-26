import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {findUpstream} from '../scripts/check-upstream.mjs';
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

test('finds nothing for an unknown fingerprint', async () => {
  assert.equal(await findUpstream('TS0601', '_TZE200_maxsenex1'), null);
});

test('the command line answers for a Zigbee model and a manufacturer name', async () => {
  assert.deepEqual(await run('TS0601', '_TZE284_atuj3i0w'), {code: 0, stdout: M8PRO, stderr: ''});
  assert.deepEqual(await run('TS0601', '_TZE200_maxsenex1'), {code: 0, stdout: NOT_UPSTREAM, stderr: ''});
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
