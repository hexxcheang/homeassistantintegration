// Turns a raw DP export into datapoints/<model>.json. It never invents a role, a label encoding or a
// label length: what an export cannot say becomes a question for the developer.
import {access, copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {datapointProblems, modelNameProblem, SpecError, validateSpec} from '../src/lib/spec.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));

const ACCEPTED = [
  'It reads three shapes:',
  '(1) a Tuya things data model JSON, {services: [{properties: [...]}]};',
  '(2) a Tuya device specification JSON, {functions: [...], status: [...]}, or the same under "result";',
  '(3) the CSV template templates/datapoints.csv, saved as a .csv file.',
].join(' ');

const CSV_COLUMNS = [
  'id', 'code', 'name', 'type', 'access', 'min', 'max', 'scale', 'unit', 'values', 'role', 'gang', 'encoding',
  'maxLength', 'maxUnit',
];
const CSV_NUMBERS = ['id', 'min', 'max', 'scale', 'gang', 'maxLength'];

const TYPE_NAMES = {
  Boolean: 'bool', bool: 'bool', Integer: 'value', value: 'value', Enum: 'enum', enum: 'enum',
  String: 'string', string: 'string', Raw: 'raw', raw: 'raw', Bitmap: 'bitmap', bitmap: 'bitmap',
};
// The things data model writes write-only as "wr".
const ACCESS_NAMES = {ro: 'ro', rw: 'rw', wr: 'wo', wo: 'wo'};

/** A name this importer does not know is passed on as written, so that the checker can quote it. */
const mapped = (names, name) => (Object.hasOwn(names, name) ? names[name] : name);

/** One datapoint in the spec's key order, without the fields that do not apply to it. */
function datapoint({id, code, name, type, access, min, max, scale, unit, values, role, gang, encoding, maxLength, maxUnit}) {
  const specType = mapped(TYPE_NAMES, type);
  const fields = {
    id,
    code,
    name: name || code,
    type: specType,
    access: mapped(ACCESS_NAMES, access),
    // Tuya leaves out a scale of 0 and an empty unit; limits have no default.
    ...(specType === 'value' && {min, max, scale: scale ?? 0, unit: unit ?? ''}),
    ...(specType === 'enum' && {values}),
    role,
    gang,
    encoding,
    maxLength,
    maxUnit,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

const refuse = (problem) => {
  throw new SpecError([`${problem} ${ACCEPTED}`], 'The export');
};

function fromThingsModel({services}) {
  const all = (kind) => services.flatMap((service) => service?.[kind] ?? []);
  const rows = all('properties').map((property) => {
    const {type, min, max, scale, unit, range} = property?.typeSpec ?? {};
    return datapoint({
      id: property?.abilityId, code: property?.code, name: property?.name, access: property?.accessMode,
      type, min, max, scale, unit, values: range,
    });
  });
  const skipped = [...all('actions'), ...all('events')].map((ability) => `${ability?.code} (${ability?.abilityId})`);
  const questions = skipped.length
    ? [`The export also has actions or events that were not imported: ${skipped.join(', ')}. Does the device need any of them?`]
    : [];
  return {rows, problems: [], questions};
}

function fromSpecification({functions = [], status = []}) {
  const problems = [];
  // The documentation spells the DP number "dp_id" in its field list and "dpId" in its example.
  const read = (entry) => ({...entry, id: entry?.dp_id ?? entry?.dpId});
  const entries = functions.map(read).map((entry) => ({...entry, access: 'wo'}));
  const writable = [...entries];

  for (const entry of status.map(read)) {
    const twin = writable.find((f) => f.id !== undefined && f.id === entry.id && f.code === entry.code && f.access === 'wo');
    if (twin) twin.access = 'rw';
    else entries.push({...entry, access: 'ro'});
  }

  if (entries.length && entries.every((entry) => entry.id === undefined)) {
    problems.push(
      'No entry has a dp_id. Export the v1.1 specification (GET /v1.1/devices/{device_id}/specifications) ' +
        'or the things data model instead.',
    );
  }

  const rows = entries.map((entry) => {
    let values = {};
    try {
      values = JSON.parse(entry.values || '{}') ?? {};
    } catch {
      problems.push(`DP ${entry.id} (${entry.code}) has a "values" field that is not valid JSON. Export it again.`);
    }
    const {min, max, scale, unit, range} = values;
    return datapoint({...entry, min, max, scale, unit, values: range});
  });
  return {rows, problems, questions: []};
}

function fromJson(text) {
  let data;
  try {
    data = JSON.parse(text);
    // Both API responses wrap their answer in "result", and the data model sends "model" as a JSON string.
    data = data?.result ?? data;
    if (data?.model) data = typeof data.model === 'string' ? JSON.parse(data.model) : data.model;
  } catch {
    refuse('The file is not valid JSON.');
  }
  if (Array.isArray(data?.services)) return fromThingsModel(data);
  if (Array.isArray(data?.functions) || Array.isArray(data?.status)) return fromSpecification(data);
  return refuse('The JSON is not a shape this importer knows.');
}

/** Splits CSV text into rows of cells, honouring quoted cells. */
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') cell += source[(i += 1)];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') {
      rows.push([...row, cell.trim()]);
      row = [];
      cell = '';
    } else cell += char;
  }
  rows.push([...row, cell.trim()]);
  return rows;
}

function fromCsv(text) {
  const [header, ...lines] = csvRows(text);
  if (header.join(',') !== CSV_COLUMNS.join(',')) {
    refuse(`The CSV header is not the template's (${CSV_COLUMNS.join(',')}).`);
  }
  const problems = [];
  const rows = [];
  lines.forEach((cells, index) => {
    if (cells.every((cell) => cell === '')) return;
    if (cells.length !== CSV_COLUMNS.length) {
      problems.push(
        `Row ${index + 2} of the CSV has ${cells.length} cells instead of ${CSV_COLUMNS.length}. ` +
          'Put quotes around a cell that holds a comma.',
      );
      return;
    }
    const fields = Object.fromEntries(
      CSV_COLUMNS.map((column, i) => {
        const cell = cells[i];
        if (cell === '') return [column, undefined];
        if (column === 'values') return [column, cell.split('|').map((value) => value.trim())];
        // A cell that is not a number stays text, so that the checker can quote it.
        const number = CSV_NUMBERS.includes(column) && /^-?\d+(\.\d+)?$/.test(cell);
        return [column, number ? Number(cell) : cell];
      }),
    );
    rows.push(datapoint(fields));
  });
  return {rows, problems, questions: []};
}

/**
 * @param {string} text the raw export
 * @param {'json'|'csv'} kind
 * @returns {{datapoints: object[], questions: string[]}}
 * @throws {SpecError} listing every problem in the export
 */
export function importExport(text, kind) {
  const {rows, problems, questions} = kind === 'csv' ? fromCsv(text) : fromJson(text);
  const all = [...problems, ...datapointProblems(rows)];
  if (all.length) throw new SpecError(all, 'The export');

  const datapoints = rows.toSorted((a, b) => a.id - b.id);
  for (const {id, code, type, role} of datapoints) {
    if (type === 'string' && role === undefined && /name/i.test(code)) {
      questions.push(`DP ${id} (${code}) looks like a screen label: which encoding and maximum length does it use?`);
    }
  }
  return {datapoints, questions};
}

const exists = (file) => access(file).then(() => true, () => false);

/**
 * Writes datapoints/<model>.json and keeps the raw export beside it. Nothing is written unless both
 * the export and the resulting spec are sound.
 */
export async function importFile(rawFile, {model, name, zigbeeModel, manufacturers = [], force = false, root = KIT_ROOT}) {
  const modelProblem = modelNameProblem(model);
  if (modelProblem) throw new SpecError([modelProblem], 'The import');

  const extension = extname(rawFile).toLowerCase();
  if (extension !== '.json' && extension !== '.csv') refuse(`${rawFile} is not a .json or .csv file.`);
  const text = await readFile(rawFile, 'utf8').catch(() => {
    throw new SpecError([`Cannot read ${rawFile}. Check the path and try again.`], 'The import');
  });
  const {datapoints, questions} = importExport(text, extension.slice(1));

  const placeholder = !zigbeeModel || manufacturers.length === 0;
  if (placeholder) {
    questions.push(
      `What are the zigbeeModel and manufacturerName of ${model}? Zigbee2MQTT shows both when the device joins. ` +
        'Until both are given, the spec has a placeholder fingerprint and may not match the real device.',
    );
  }
  const spec = validateSpec({
    schema: 1,
    model,
    name: name ?? model,
    fictional: model.startsWith('example-'),
    tuyaProductId: null,
    zigbeeModel: zigbeeModel ?? 'TS0601',
    manufacturerNames: manufacturers.length ? manufacturers : ['_TZE200_placeholder'],
    fingerprintPlaceholder: placeholder,
    datapoints,
  });

  const specFile = join(root, 'datapoints', `${model}.json`);
  if (!force && (await exists(specFile))) {
    throw new SpecError([`${specFile} already exists. Add --force to replace it, and any roles added to it by hand.`], 'The import');
  }
  const rawCopy = join(root, 'datapoints', 'raw', `${model}${extension}`);
  await mkdir(join(root, 'datapoints', 'raw'), {recursive: true});
  if (resolve(rawFile) !== resolve(rawCopy)) await copyFile(rawFile, rawCopy);
  await writeFile(specFile, `${JSON.stringify(spec, null, 2)}\n`);
  return {specFile, rawCopy, questions};
}

const USAGE =
  'Usage: npm run import -- <raw file> --model <model> [--name <text>] [--zigbee-model <id>] ' +
  '[--manufacturer <name> ...] [--force]';

async function main(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        model: {type: 'string'},
        name: {type: 'string'},
        'zigbee-model': {type: 'string'},
        manufacturer: {type: 'string', multiple: true},
        force: {type: 'boolean'},
        out: {type: 'string'},
      },
    });
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  const {values, positionals} = parsed;
  if (positionals.length !== 1) throw new Error(`Give exactly one raw file.\n${USAGE}`);
  if (!values.model) throw new Error(`Name the model with --model.\n${USAGE}`);

  // npm runs scripts from the kit's folder; a path the developer typed is relative to where they were.
  const from = process.env.npm_lifecycle_event === 'import' ? process.env.INIT_CWD : undefined;
  const {specFile, rawCopy, questions} = await importFile(resolve(from ?? process.cwd(), positionals[0]), {
    model: values.model,
    name: values.name,
    zigbeeModel: values['zigbee-model'],
    manufacturers: values.manufacturer,
    force: values.force,
    root: values.out ? resolve(values.out) : KIT_ROOT,
  });
  console.log(`Wrote ${specFile}\nKept the raw export as ${rawCopy}`);
  for (const question of questions) console.log(`Ask the developer: ${question}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
