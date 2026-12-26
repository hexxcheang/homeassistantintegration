// npm run test:z2m: runs every converter in the real Zigbee2MQTT, installed into a temporary folder for this run.
// It downloads a large package, so it is not part of npm test.
import {execFile} from 'node:child_process';
import {mkdtemp, readdir, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const LIBRARY = 'zigbee-herdsman-converters';
const CHECK = fileURLToPath(new URL('check.mjs', import.meta.url));
const MINUTE = 60_000;
const run = promisify(execFile);
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

/** npm, started without a shell so that it works alike on every system. */
const npm = (args, options) => {
  const script = process.env.npm_execpath;
  if (!script) throw new Error('Start this check with npm run test:z2m.');
  return run(process.execPath, [script, ...args], {maxBuffer: 1 << 26, timeout: 10 * MINUTE, ...options});
};

/** Installs Zigbee2MQTT the way a release has it: every dependency in its own node_modules. Returns its folder. */
async function install(folder, version, libraryVersion) {
  await npm(['pack', `zigbee2mqtt@${version}`, '--pack-destination', folder], {cwd: folder});
  const [archive] = (await readdir(folder)).filter((name) => name.endsWith('.tgz'));
  await run('tar', ['-xzf', archive], {cwd: folder});
  const app = join(folder, 'package');
  const manifest = await readJson(join(app, 'package.json'));
  const needs = manifest.dependencies[LIBRARY];
  if (needs !== libraryVersion) {
    throw new Error(
      `zigbee2mqtt ${version} depends on ${LIBRARY} ${needs}, and the kit is tested with ${libraryVersion}. ` +
        'Correct config.zigbee2mqtt or the library version in package.json.',
    );
  }
  // Only what it needs to run: the tools it is developed with would be looked up as well.
  const {devDependencies: _, scripts: __, ...rest} = manifest;
  await writeFile(join(app, 'package.json'), JSON.stringify(rest));
  await npm(['install', '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'], {cwd: app});
  return app;
}

const {config, devDependencies} = await readJson(new URL('../../package.json', import.meta.url));
const folder = await realpath(await mkdtemp(join(tmpdir(), 'maxsen-z2m-')));
try {
  console.log(`Installing zigbee2mqtt ${config.zigbee2mqtt} into a temporary folder…`);
  const app = await install(folder, config.zigbee2mqtt, devDependencies[LIBRARY]);
  // Zigbee2MQTT changes the modules it runs with and keeps timers, so it gets a process of its own.
  const {stdout, stderr} = await run(process.execPath, [CHECK, app, join(folder, 'data')], {timeout: 3 * MINUTE});
  process.stderr.write(stderr);
  process.stdout.write(stdout);
} catch (error) {
  // What a command printed says more than that it failed.
  const said = [error.stdout, error.stderr].filter(Boolean).join('\n');
  console.error(said && !error.killed ? said : `${said}\n${error.message}`);
  process.exitCode = 1;
} finally {
  await rm(folder, {recursive: true, force: true, maxRetries: 5});
}
