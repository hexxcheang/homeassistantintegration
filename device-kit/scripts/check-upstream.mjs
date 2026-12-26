// Says whether zigbee-herdsman-converters already supports a device, before anyone writes a definition for it.
import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import * as zhc from 'zigbee-herdsman-converters';
import library from 'zigbee-herdsman-converters/package.json' with {type: 'json'};
import {DEVICE_TYPES, exposedProperties, standInDevice} from '../src/lib/reuse.mjs';
import {modelNameProblem, validateSpec} from '../src/lib/spec.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The library logs every lookup to the console unless told otherwise. */
export function quietLibrary() {
  const ignore = () => {};
  zhc.setLogger({debug: ignore, info: ignore, warning: (text) => console.warn(text), error: (text) => console.error(text)});
}

/**
 * What the pinned library makes of a device with this fingerprint, under the brand it is sold as.
 * @returns {Promise<{vendor: string, model: string, description: string, exposes: string[]} | null>}
 */
export async function findUpstream(zigbeeModel, manufacturerName) {
  for (const type of DEVICE_TYPES) {
    const device = standInDevice(zigbeeModel, manufacturerName, type);
    const definition = await zhc.findByDevice(device);
    if (definition) {
      const {vendor, model, description} = definition;
      return {vendor, model, description, exposes: exposedProperties(definition, device)};
    }
  }
  return null;
}

const answer = (found) =>
  found
    ? `Already supported upstream as ${found.vendor} ${found.model} (${found.description}). Take the branded-reuse path.`
    : `Not in zigbee-herdsman-converters ${library.version}. Write a new definition.`;

/** What to change in the kit to reuse the upstream device. */
function nextSteps({model, openQuestions = []}, {vendor, model: upstreamModel}) {
  return [
    'Do this next:',
    `1. Add this line to datapoints/${model}.json:`,
    `   "reuse": {"vendor": ${JSON.stringify(vendor)}, "model": ${JSON.stringify(upstreamModel)}},`,
    `2. Replace everything in src/devices/${model}.mjs with:`,
    `   import spec from '../../datapoints/${model}.json' with {type: 'json'};`,
    "   import {brandedReuse} from '../lib/reuse.mjs';",
    '',
    '   export default await brandedReuse(spec);',
    ...(openQuestions.length
      ? [`3. Delete "openQuestions" from datapoints/${model}.json: a reused device does not use the datapoints they are about.`]
      : []),
  ];
}

async function readSpec(root, model) {
  const problem = modelNameProblem(model);
  if (problem) throw new Error(problem);
  return readFile(join(root, 'datapoints', `${model}.json`), 'utf8')
    .then((text) => validateSpec(JSON.parse(text)))
    .catch((error) => {
      throw new Error(`Cannot use datapoints/${model}.json: ${error.message}\nCorrect it, then run this check again.`);
    });
}

/** The lines to print for a spec with a real fingerprint. */
async function checkSpec(spec) {
  const results = [];
  for (const name of spec.manufacturerNames) results.push({name, found: await findUpstream(spec.zigbeeModel, name)});

  const answers = results.map(({found}) => answer(found));
  if (new Set(answers).size > 1) {
    return [
      ...results.map(({name}, i) => `${spec.zigbeeModel} ${name}: ${answers[i]}`),
      `The manufacturer names of ${spec.model} do not lead to one answer. Give each group its own model and spec.`,
    ];
  }
  const [{found}] = results;
  const done = found && spec.reuse?.vendor === found.vendor && spec.reuse.model === found.model;
  return [answers[0], ...(found && !done ? nextSteps(spec, found) : [])];
}

const USAGE =
  'Usage: npm run check-upstream -- <zigbee model> <manufacturer name>\n' +
  '   or: npm run check-upstream -- --model <model> [--root <kit folder>]';

async function main(args) {
  let parsed;
  try {
    parsed = parseArgs({args, allowPositionals: true, options: {model: {type: 'string'}, root: {type: 'string'}}});
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  const {values, positionals} = parsed;
  if (positionals.length !== (values.model ? 0 : 2)) {
    throw new Error(`Give a Zigbee model and a manufacturer name, or a model of this kit with --model.\n${USAGE}`);
  }
  quietLibrary();
  if (!values.model) {
    console.log(answer(await findUpstream(...positionals)));
    return;
  }

  const spec = await readSpec(values.root ? resolve(values.root) : KIT_ROOT, values.model);
  if (spec.fingerprintPlaceholder) {
    console.error(
      `${spec.model} has a placeholder fingerprint, so this check means nothing yet. ` +
        'Run it again when the real fingerprint is known.',
    );
    process.exitCode = 2;
    return;
  }
  console.log((await checkSpec(spec)).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
