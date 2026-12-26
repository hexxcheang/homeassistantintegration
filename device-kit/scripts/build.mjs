// Bundles every src/devices/<model>.mjs into converters/<model>.mjs, one file that Zigbee2MQTT can load.
import {mkdir, readdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {isBuiltin} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import * as esbuild from 'esbuild';
import {ALL_DP_MODEL, modelNameProblem, validateSpec} from '../src/lib/spec.mjs';
import {loadConverterText} from './load-converter.mjs';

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
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    throw new Error(`${file} does not hold a spec: it must be one JSON object. Correct it and build again.`);
  }
  validateSpec(spec);
  if (spec.model !== model) {
    throw new Error(`${file} is for the model ${spec.model}. Name the spec, its source and its model alike.`);
  }
  return spec;
}

const countText = (questions) => (questions.length === 1 ? '1 open question' : `${questions.length} open questions`);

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
  const {text} = outputFiles[0];
  await loadConverterText(`${model}.mjs`, text).catch((error) => {
    throw new Error(`converters/${model}.mjs would not load in Zigbee2MQTT: ${error.message}`);
  });
  return text;
}

/**
 * Builds every device, or with `check` only compares. A device whose spec has open questions is skipped.
 * Nothing is written unless every other device builds and loads.
 * @param {{root?: string, check?: boolean, model?: string}} [options] with `model`, only that device is
 *   built, and its open questions are an error
 * @returns {Promise<{written: string[], stale: string[], warnings: string[], skipped: string[]}>} `stale`
 *   and `skipped` hold one sentence per converter
 * @throws {Error} with one message for all devices that cannot be built, and `skipped` as above
 */
export async function buildConverters({root = KIT_ROOT, check = false, model: only} = {}) {
  const nameProblem = only === undefined ? null : modelNameProblem(only);
  if (nameProblem) throw new Error(nameProblem);
  // esbuild reports real paths, and a temporary folder is often behind a link.
  const kit = await realpath(root);
  const models = await modulesIn(join(kit, 'src/devices'));
  if (only !== undefined && !models.includes(only)) {
    throw new Error(`There is no src/devices/${only}.mjs. Run npm run import for this device first.`);
  }
  const built = [];
  const warnings = [];
  const skipped = [];
  const problems = [];
  for (const model of only === undefined ? models : [only]) {
    try {
      const spec = await readSpec(kit, model);
      const {openQuestions = []} = spec;
      if (openQuestions.length) {
        const where = `${countText(openQuestions)} in datapoints/${model}.json.`;
        if (only === undefined) {
          skipped.push(`Skipped ${model}: ${where}`);
          continue;
        }
        throw new Error(
          `${model} has ${where} Answer each one, then delete it from openQuestions.\n` +
            openQuestions.map((question) => `- ${question}`).join('\n'),
        );
      }
      if (spec.fingerprintPlaceholder) {
        warnings.push(`Warning: ${model} has a placeholder fingerprint. Do not expect it to match the real device.`);
      }
      if (!spec.reuse && spec.zigbeeModel !== ALL_DP_MODEL) {
        warnings.push(
          `Warning: ${model} has Zigbee model ${spec.zigbeeModel}, not ${ALL_DP_MODEL}. This kit defines only all-DP ` +
            `devices. Run npm run check-upstream -- --model ${model}.`,
        );
      }
      built.push({file: `converters/${model}.mjs`, text: await bundle(kit, model)});
    } catch (error) {
      problems.push(error.message);
    }
  }
  if (problems.length) throw Object.assign(new Error(problems.join('\n')), {skipped});

  if (!check) {
    if (built.length) await mkdir(join(kit, 'converters'), {recursive: true});
    for (const {file, text} of built) await writeFile(join(kit, file), text);
    return {written: built.map(({file}) => file), stale: [], warnings, skipped};
  }

  const stale = [];
  for (const {file, text} of built) {
    const current = await readFile(join(kit, file), 'utf8').catch(() => null);
    if (current !== text) stale.push(`${file} is out of date. Run npm run build.`);
  }
  for (const model of only === undefined ? await modulesIn(join(kit, 'converters')) : []) {
    if (!models.includes(model)) {
      stale.push(`converters/${model}.mjs has no source in src/devices. Delete it, or restore its source.`);
    }
  }
  return {written: [], stale, warnings, skipped};
}

const USAGE = 'Usage: npm run build -- [--model <model>] [--check] [--root <kit folder>]';

async function main(args) {
  let values;
  try {
    ({values} = parseArgs({args, options: {check: {type: 'boolean'}, model: {type: 'string'}, root: {type: 'string'}}}));
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  const {check, model} = values;
  const root = values.root ? resolve(values.root) : KIT_ROOT;
  const sayAll = (lines = []) => lines.forEach((line) => console.log(line));
  const {written, stale, warnings, skipped} = await buildConverters({root, check, model}).catch((error) => {
    sayAll(error.skipped);
    throw error;
  });
  sayAll(skipped);
  for (const warning of warnings) console.warn(warning);
  for (const problem of stale) console.error(problem);
  if (stale.length) process.exitCode = 1;
  else if (check && model) console.log(`converters/${model}.mjs is up to date.`);
  else if (check) console.log(`Every ${skipped.length ? 'other ' : ''}converter is up to date.`);
  else if (written.length) console.log(written.map((file) => `Wrote ${file}`).join('\n'));
  else if (!skipped.length) console.log('There are no devices in src/devices to build.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
