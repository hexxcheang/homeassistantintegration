// Says whether zigbee-herdsman-converters already supports a device, before anyone writes a definition for it.
import {readdir, readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import * as zhc from 'zigbee-herdsman-converters';
import library from 'zigbee-herdsman-converters/package.json' with {type: 'json'};
import {allowsNames, exposedProperties, isForZigbeeModel, standInDevice} from '../src/lib/reuse.mjs';
import {ALL_DP_MODEL, modelNameProblem, PLACEHOLDER_MANUFACTURER, validateSpec} from '../src/lib/spec.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The library logs every lookup to the console unless told otherwise. */
export function quietLibrary() {
  const ignore = () => {};
  zhc.setLogger({debug: ignore, info: ignore, warning: (text) => console.warn(text), error: (text) => console.error(text)});
}

// What a library fingerprint may ask for beyond the two names a spec has, as a developer reads it.
const TRAITS = {
  applicationVersion: 'application version',
  softwareBuildID: 'software build ID',
  hardwareVersion: 'hardware version',
  stackVersion: 'stack version',
  zclVersion: 'ZCL version',
  dateCode: 'date code',
  type: 'device type',
  powerSource: 'power source',
  manufacturerID: 'manufacturer ID',
  ieeeAddr: 'IEEE address',
  endpoints: 'endpoints',
};
const traitsOf = (print) => Object.keys(TRAITS).filter((trait) => print[trait] !== undefined);

/** A device with the two names that also has everything the fingerprint asks for. */
function deviceMatching(zigbeeModel, manufacturerName, print) {
  const endpoints = (print.endpoints ?? []).map((endpoint) => ({inputClusters: [], outputClusters: [], ...endpoint}));
  return {
    ...standInDevice(zigbeeModel, manufacturerName),
    ...Object.fromEntries(traitsOf(print).map((trait) => [trait, print[trait]])),
    // The library matches an address with a pattern; this one matches the pattern of this fingerprint alone.
    ieeeAddr: {match: (pattern) => (String(pattern) === String(print.ieeeAddr) ? [] : null)},
    endpoints,
    getEndpoint: (id) => endpoints.find(({ID}) => ID === id),
  };
}

const either = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`);

/** Says which devices the fingerprints ask for, with the values of a single trait taken together. */
function conditionText(prints) {
  const readable = (value) => String(value).replaceAll('\0', '');
  const valuesByTrait = new Map();
  const others = [];
  for (const print of prints) {
    const traits = traitsOf(print);
    if (traits.length === 1 && traits[0] !== 'endpoints') {
      const [trait] = traits;
      valuesByTrait.set(trait, [...(valuesByTrait.get(trait) ?? []), readable(print[trait])]);
    } else {
      others.push(
        traits
          .map((trait) => (trait === 'endpoints' ? 'certain endpoints' : `${TRAITS[trait]} ${readable(print[trait])}`))
          .join(' and '),
      );
    }
  }
  const single = [...valuesByTrait].map(([trait, values]) => `${TRAITS[trait]} ${either([...new Set(values)])}`);
  return [...new Set([...single, ...others])].join('; or ');
}

/** Every fingerprint of a library definition, those of its white labels included. */
const fingerprintsOf = ({fingerprint = [], whiteLabel = []}) =>
  [...fingerprint, ...whiteLabel.flatMap((label) => label.fingerprint ?? [])];

async function lookUp(device) {
  const definition = await zhc.findByDevice(device);
  if (!definition) return null;
  const {vendor, model, description} = definition;
  return {vendor, model, description, exposes: exposedProperties(definition, device)};
}

/**
 * What the pinned library makes of a device with this fingerprint, under the brand it is sold as.
 *
 * The library may also look at things only the paired device can tell, such as its application version. When
 * they would change the answer, there is no single one: the result has only `alternatives`, each with `when` it
 * applies. An alternative that is null stands for "not in the library".
 * @typedef {{vendor: string, model: string, description: string, exposes: string[]}} Upstream
 * @returns {Promise<Upstream | {alternatives: Array<(Upstream & {when: string}) | null>} | null>}
 */
export async function findUpstream(zigbeeModel, manufacturerName) {
  const usual = await lookUp(standInDevice(zigbeeModel, manufacturerName));
  const keyOf = (found) => JSON.stringify([found?.vendor, found?.model]);

  const {default: devices} = await import('zigbee-herdsman-converters/devices/index');
  const prints = devices.default
    .filter((definition) => isForZigbeeModel(definition, zigbeeModel))
    .flatMap(fingerprintsOf)
    .filter((print) => traitsOf(print).length && allowsNames(print, {zigbeeModel, manufacturerName}));

  const others = new Map();
  for (const print of prints) {
    const found = await lookUp(deviceMatching(zigbeeModel, manufacturerName, print));
    if (!found || keyOf(found) === keyOf(usual)) continue;
    const other = others.get(keyOf(found)) ?? {found, prints: []};
    other.prints.push(print);
    others.set(keyOf(found), other);
  }
  if (others.size === 0) return usual;
  return {
    alternatives: [
      usual && {...usual, when: 'otherwise'},
      ...[...others.values()].map((other) => ({...other.found, when: conditionText(other.prints)})),
    ],
  };
}

/** Every upstream device a result of findUpstream allows. */
export const upstreamChoices = (found) => (found?.alternatives ?? [found]).filter(Boolean);

/** Whether a spec's "reuse" names this upstream device. */
export const isChosen = ({reuse}, {vendor, model}) => reuse?.vendor === vendor && reuse.model === model;

/**
 * Whether code of the library compares a device's model with this name, or keeps a table by it: such code does
 * not run once the device is called something else. A text search, so it may name a device too many.
 */
export async function dependsOnName(model) {
  const escaped = model.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const quoted = new RegExp(`(["'\`])${escaped}\\1`);
  const key = new RegExp(`(^|[\\s{,])${escaped}:`);
  const usesModel = (line) => /\.model\b/.test(line) && (quoted.test(line) || key.test(line));
  // A legacy converter may only be named after a device, as in "ZVG1: {cluster: …}", and log under that name.
  const converter = new RegExp(`^\\s*${escaped}: \\{`);
  const isConverter = (line, next) => converter.test(line) && next.some((each) => /^\s*(cluster|key):/.test(each));
  // Outside the device files a model name is there to be compared with, unless it is a Zigbee model.
  const mentions = (line) => (quoted.test(line) && !line.includes('modelID')) || new RegExp(`^\\s*${escaped}:`).test(line);

  const root = new URL('./dist/', import.meta.resolve('zigbee-herdsman-converters/package.json'));
  for (const [folder, matches] of [['lib/', mentions], ['converters/', mentions], ['devices/', usesModel]]) {
    const files = (await readdir(new URL(folder, root))).filter((file) => file.endsWith('.js'));
    for (const file of files) {
      const lines = (await readFile(new URL(`${folder}${file}`, root), 'utf8')).split('\n');
      const depends = (line, i) =>
        !/^\s*(\/\/|\*)/.test(line) && !line.includes('firstDpValue(') && matches(line) &&
        !isConverter(line, lines.slice(i + 1, i + 4));
      if (lines.some(depends)) return true;
    }
  }
  return false;
}

const LIBRARY = `zigbee-herdsman-converters ${library.version}`;

/** A library fingerprint that is this one but for the letter case, as "<Zigbee model> <manufacturer name>", or null. */
async function caseTwin(zigbeeModel, manufacturerName) {
  const {default: devices} = await import('zigbee-herdsman-converters/devices/index');
  const known = devices.default
    .flatMap(fingerprintsOf)
    .filter(({modelID, manufacturerName: name}) => modelID && name)
    .map(({modelID, manufacturerName: name}) => `${modelID} ${name}`);
  const wanted = `${zigbeeModel} ${manufacturerName}`;
  if (known.includes(wanted)) return null;
  return known.find((each) => each.toLowerCase() === wanted.toLowerCase()) ?? null;
}

/** A device the library does not have is for this kit only when every feature of it is a Tuya DP. */
const notUpstream = (zigbeeModel) =>
  zigbeeModel === ALL_DP_MODEL
    ? `Not in ${LIBRARY}. Write a new definition.`
    : `Not in ${LIBRARY}. This is a standard-cluster device (Zigbee model ${zigbeeModel}), which this kit does not ` +
      'define. Report it for manual handling.';

/** The lines that answer for one fingerprint, and whether they keep the device from being built now. */
async function answerFor(found, zigbeeModel, manufacturerName) {
  const lines = [];
  const twin = await caseTwin(zigbeeModel, manufacturerName);
  if (!found) lines.push(twin ? `Not in ${LIBRARY} under this name.` : notUpstream(zigbeeModel));
  else if (found.alternatives) {
    lines.push(
      `${LIBRARY} has more than one answer for this device:`,
      ...found.alternatives.map((each) =>
        each ? `- ${each.vendor} ${each.model} (${each.description}): ${each.when}` : '- Not supported: otherwise'),
      "Which one applies depends on the device's firmware. " +
        'Pair the device and use the model Zigbee2MQTT shows for it before you choose.',
    );
  } else {
    lines.push(
      `Already supported upstream as ${found.vendor} ${found.model} (${found.description}). Take the branded-reuse path.`,
    );
  }
  let stop = false;
  for (const {model} of upstreamChoices(found)) {
    if (!(await dependsOnName(model))) continue;
    stop = true;
    lines.push(
      `The library has code that depends on this device being called ${model}; under a Maxsen name that code will ` +
        'not run. Report this device for manual handling.',
    );
  }
  if (twin) {
    stop = true;
    lines.push(
      `The library has ${twin}, which differs from this device only in letter case. Compare both names with what ` +
        'Zigbee2MQTT shows for the device, and run this check again if one was wrong.',
    );
  }
  return {text: lines.join('\n'), stop};
}

const dropQuestions = (model) =>
  `Delete "openQuestions" from datapoints/${model}.json: a reused device does not need them answered.`;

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
    ...(openQuestions.length ? [`3. ${dropQuestions(model)}`] : []),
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
  for (const name of spec.manufacturerNames) {
    const found = await findUpstream(spec.zigbeeModel, name);
    results.push({name, found, ...(await answerFor(found, spec.zigbeeModel, name))});
  }
  const [{found, text, stop}] = results;
  if (results.some((each) => each.text !== text)) {
    return [
      ...results.map((each) => `${spec.zigbeeModel} ${each.name}: ${each.text}`),
      `The manufacturer names of ${spec.model} do not lead to one answer. Give each group its own model and spec.`,
    ];
  }
  if (!found || stop) return [text];
  if (upstreamChoices(found).some((each) => isChosen(spec, each))) {
    return [
      text,
      ...(found.alternatives ? [`The spec has chosen ${spec.reuse.vendor} ${spec.reuse.model}.`] : []),
      ...(spec.openQuestions?.length ? [dropQuestions(spec.model)] : []),
    ];
  }
  return [text, ...nextSteps(spec, found.alternatives ? {vendor: '<vendor>', model: '<model>'} : found)];
}

/** Without a real fingerprint there is no answer, and "not upstream" would be a wrong one. */
function refusePlaceholder(subject) {
  console.error(
    `${subject} has a placeholder fingerprint, so this check means nothing yet. ` +
      'Run it again when the real fingerprint is known.',
  );
  process.exitCode = 2;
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
    if (positionals[1] === PLACEHOLDER_MANUFACTURER) return refusePlaceholder(positionals.join(' '));
    console.log((await answerFor(await findUpstream(...positionals), ...positionals)).text);
    return;
  }

  const spec = await readSpec(values.root ? resolve(values.root) : KIT_ROOT, values.model);
  if (spec.fingerprintPlaceholder) return refusePlaceholder(spec.model);
  console.log((await checkSpec(spec)).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
