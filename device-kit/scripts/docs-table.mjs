// The datapoint table of a device's docs page, made from its spec and its built converter so that it
// cannot say something else than they do.
import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import * as zhc from 'zigbee-herdsman-converters';
import {modelNameProblem, propertyOf, validateSpec} from '../src/lib/spec.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SET = zhc.access.SET;
const code = (text) => `\`${text}\``;

/** The kind of entity Zigbee2MQTT's Home Assistant discovery makes of an expose. */
function kindOf({type, access, values}) {
  const settable = Boolean(access & SET);
  switch (type) {
    case 'binary':
      return settable ? 'Switch' : 'Binary sensor';
    case 'numeric':
      return settable ? 'Number' : 'Sensor';
    case 'enum':
      if (!settable) return 'Sensor';
      return values.length === 1 ? 'Button' : 'Select';
    case 'text':
      return settable ? 'Text' : 'Sensor';
    default:
      return 'Entity';
  }
}

/**
 * The Home Assistant entity a DP becomes through a definition's exposes, or null when it has none.
 * @param {object} dp one datapoint of a spec
 * @param {object[]} exposes of the definition, as Zigbee2MQTT prepares it
 */
export function entityFor(dp, exposes) {
  const property = propertyOf(dp);
  if (property === null) return null;

  if (dp.role === 'scene') {
    const value = `scene_${dp.gang}`;
    const action = exposes.find((expose) => expose.property === 'action' && expose.values.includes(value));
    return action ? `Device trigger ${code(value)} (property ${code('action')})` : null;
  }
  if (dp.role === 'cover_control' || dp.role === 'cover_position') {
    const covers = exposes.filter(({type}) => type === 'cover');
    const found = covers.some(({features}) => features.some((feature) => feature.property === property));
    return found ? `Cover (${code(property)})` : null;
  }
  for (const expose of exposes) {
    if (expose.type === 'cover') continue;
    if (expose.features) {
      if (expose.features.some((feature) => feature.property === property)) return `Switch ${code(property)}`;
    } else if (expose.property === property) {
      const unit = expose.unit ? ` (${expose.unit})` : '';
      return `${kindOf(expose)} ${code(property)}${unit}`;
    }
  }
  return null;
}

/** The table's lines: the header, the rule, and one row for each DP of the spec. */
export function docsTable(spec, exposes) {
  const cell = (text) => String(text).replaceAll('|', '\\|');
  return [
    '| DP | Code | Type | Access | Home Assistant entity |',
    '|----|------|------|--------|-----------------------|',
    ...spec.datapoints.map((dp) => {
      const cells = [dp.id, dp.code, dp.type, dp.access, entityFor(dp, exposes) ?? 'not yet supported'];
      return `| ${cells.map(cell).join(' | ')} |`;
    }),
  ];
}

async function tableFor(root, model) {
  const problem = modelNameProblem(model);
  if (problem) throw new Error(problem);
  const spec = await readFile(join(root, 'datapoints', `${model}.json`), 'utf8')
    .then((text) => validateSpec(JSON.parse(text)))
    .catch((error) => {
      throw new Error(`Cannot use datapoints/${model}.json: ${error.message}\nCorrect it, then run npm run build.`);
    });
  const {default: definition} = await import(pathToFileURL(join(root, 'converters', `${model}.mjs`)).href).catch(
    () => {
      throw new Error(`Cannot load converters/${model}.mjs. Run npm run build first.`);
    },
  );
  const {exposes} = zhc.prepareDefinition(definition);
  return docsTable(spec, exposes).join('\n');
}

const USAGE = 'Usage: npm run docs-table -- --model <model> [--root <kit folder>]';

async function main(args) {
  let values;
  try {
    ({values} = parseArgs({args, options: {model: {type: 'string'}, root: {type: 'string'}}}));
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  if (!values.model) throw new Error(`Name the model with --model.\n${USAGE}`);
  console.log(await tableFor(values.root ? resolve(values.root) : KIT_ROOT, values.model));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
