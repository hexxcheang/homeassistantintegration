// Bundles every src/devices/<model>.mjs into converters/<model>.mjs, one file that Zigbee2MQTT can load.
import {mkdir, readdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {isBuiltin} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import * as esbuild from 'esbuild';
import {validateSpec} from '../src/lib/spec.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const LIBRARY = 'zigbee-herdsman-converters';

const isAllowedImport = (path) =>
  path === LIBRARY || path.startsWith(`${LIBRARY}/`) || (path.startsWith('node:') && isBuiltin(path));

/** The names of the .mjs files in a folder, without the extension. A missing folder has none. */
async function modulesIn(folder) {
  const files = await readdir(folder).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return files.filter((file) => file.endsWith('.mjs')).map((file) => file.slice(0, -'.mjs'.length)).sort();
}

async function readSpec(root, model) {
  const file = `datapoints/${model}.json`;
  const text = await readFile(join(root, file), 'utf8').catch(() => {
    throw new Error(`Cannot read ${file}. src/devices/${model}.mjs needs a spec with the same name.`);
  });
  let spec;
  try {
    spec = JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON. Correct it and build again.`);
  }
  validateSpec(spec);
  if (spec.model !== model) {
    throw new Error(`${file} is for the model ${spec.model}. Name the spec, its source and its model alike.`);
  }
  const {openQuestions = []} = spec;
  if (openQuestions.length) {
    const count = openQuestions.length === 1 ? '1 open question' : `${openQuestions.length} open questions`;
    throw new Error(
      `${model} has ${count} in ${file}. Answer each one, then delete it from openQuestions.\n` +
        openQuestions.map((question) => `- ${question}`).join('\n'),
    );
  }
  return spec;
}

async function bundle(root, model) {
  const source = `src/devices/${model}.mjs`;
  const {outputFiles, metafile} = await esbuild
    .build({
      absWorkingDir: root,
      entryPoints: [source],
      outfile: `converters/${model}.mjs`,
      write: false,
      metafile: true,
      logLevel: 'silent',
      format: 'esm',
      bundle: true,
      platform: 'node',
      external: [LIBRARY, `${LIBRARY}/*`],
      // Leaves every other package as an import too, so that the check below sees it.
      packages: 'external',
      banner: {
        js: `// Maxsen ${model} — built from datapoints/${model}.json. Do not edit; run npm run build.`,
      },
    })
    .catch((error) => {
      const reasons = (error.errors ?? [{text: error.message}]).map(({text, location}) =>
        location ? `${text} (${location.file}, line ${location.line})` : text,
      );
      throw new Error(`${source} cannot be built: ${reasons.join('; ')}`);
    });

  if (!(`datapoints/${model}.json` in metafile.inputs)) {
    throw new Error(`${source} does not import datapoints/${model}.json. Build the definition from its own spec.`);
  }
  // This sees static imports only: a computed `import(name)` in a source cannot be seen here.
  const imports = Object.values(metafile.outputs).flatMap((output) => output.imports.map(({path}) => path));
  const refused = [...new Set(imports)].filter((path) => !isAllowedImport(path));
  if (refused.length) {
    throw new Error(
      `converters/${model}.mjs would import ${refused.map((path) => `'${path}'`).join(', ')}. ` +
        `A converter may import only ${LIBRARY} and node: built-ins. Remove that import from its source.`,
    );
  }
  return outputFiles[0].text;
}

/**
 * Builds every device, or with `check` only compares. Nothing is written unless every device builds.
 * @returns {Promise<{written: string[], stale: string[], warnings: string[]}>} `stale` holds one
 *   sentence per converter that is out of date
 * @throws {Error} with one message for all devices that cannot be built
 */
export async function buildConverters({root = KIT_ROOT, check = false} = {}) {
  // esbuild reports real paths, and a temporary folder is often behind a link.
  const kit = await realpath(root);
  const models = await modulesIn(join(kit, 'src/devices'));
  const built = [];
  const warnings = [];
  const problems = [];
  for (const model of models) {
    try {
      const spec = await readSpec(kit, model);
      if (spec.fingerprintPlaceholder) {
        warnings.push(`Warning: ${model} has a placeholder fingerprint and will not match a real device.`);
      }
      built.push({file: `converters/${model}.mjs`, text: await bundle(kit, model)});
    } catch (error) {
      problems.push(error.message);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));

  if (!check) {
    if (built.length) await mkdir(join(kit, 'converters'), {recursive: true});
    for (const {file, text} of built) await writeFile(join(kit, file), text);
    return {written: built.map(({file}) => file), stale: [], warnings};
  }

  const stale = [];
  for (const {file, text} of built) {
    const current = await readFile(join(kit, file), 'utf8').catch(() => null);
    if (current !== text) stale.push(`${file} is out of date. Run npm run build.`);
  }
  for (const model of await modulesIn(join(kit, 'converters'))) {
    if (!models.includes(model)) {
      stale.push(`converters/${model}.mjs has no source in src/devices. Delete it, or restore its source.`);
    }
  }
  return {written: [], stale, warnings};
}

const USAGE = 'Usage: npm run build -- [--check] [--root <kit folder>]';

async function main(args) {
  let values;
  try {
    ({values} = parseArgs({args, options: {check: {type: 'boolean'}, root: {type: 'string'}}}));
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  const root = values.root ? resolve(values.root) : KIT_ROOT;
  const {written, stale, warnings} = await buildConverters({root, check: values.check});
  for (const warning of warnings) console.warn(warning);
  for (const problem of stale) console.error(problem);
  if (stale.length) process.exitCode = 1;
  else if (values.check) console.log('Every converter is up to date.');
  else if (written.length === 0) console.log('There are no devices in src/devices to build.');
  else console.log(written.map((file) => `Wrote ${file}`).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
