// Turns a raw DP export into datapoints/<model>.json. It never invents a role, a label encoding or a
// label length: what an export cannot say becomes a question for the developer.
import {copyFile, mkdir, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {
  ALL_DP_MODEL, datapointProblems, modelNameProblem, PLACEHOLDER_MANUFACTURER, SpecError, validateSpec,
} from '../src/lib/spec.mjs';
import {HAND_FIELDS, mergeDatapoints, stillOpen} from './merge.mjs';
import {outcomesOf, roleQuestions, ROLES_LINE, valueQuestions} from './questions.mjs';

const KIT_ROOT = fileURLToPath(new URL('..', import.meta.url));

const ACCEPTED = [
  'It reads three shapes:',
  '(1) a Tuya things data model JSON, {services: [{properties: [...]}]};',
  '(2) a Tuya device specification JSON, {functions: [...], status: [...]}, or the same under "result";',
  '(3) the CSV template templates/datapoints.csv, saved as a .csv file.',
].join(' ');

const CSV_COLUMNS = [
  'id', 'code', 'name', 'type', 'access', 'min', 'max', 'scale', 'step', 'unit', 'values', 'role', 'gang',
  'property', 'encoding', 'maxLength', 'maxUnit',
];
const CSV_NUMBERS = ['id', 'min', 'max', 'scale', 'step', 'gang', 'maxLength'];

const TYPE_NAMES = {
  Boolean: 'bool', bool: 'bool', Integer: 'value', value: 'value', Enum: 'enum', enum: 'enum',
  String: 'string', string: 'string', Raw: 'raw', raw: 'raw', Bitmap: 'bitmap', bitmap: 'bitmap',
};
// The things data model writes write-only as "wr".
const ACCESS_NAMES = {ro: 'ro', rw: 'rw', wr: 'wo', wo: 'wo'};

/** A name this importer does not know is passed on as written, so that the checker can quote it. */
const mapped = (names, name) => (Object.hasOwn(names, name) ? names[name] : name);

/** One datapoint in the spec's key order, without the fields that do not apply to it. */
function datapoint(source) {
  const {id, code, name, type, access, min, max, scale, step, unit, values} = source;
  const {role, gang, property, encoding, maxLength, maxUnit} = source;
  const specType = mapped(TYPE_NAMES, type);
  const fields = {
    id,
    code,
    name: name || code,
    type: specType,
    access: mapped(ACCESS_NAMES, access),
    // A missing scale or unit is filled so the spec holds together, and asked about; limits have no default.
    ...(specType === 'value' && {min, max, scale: scale ?? 0, step, unit: unit ?? ''}),
    ...(specType === 'enum' && {values}),
    role,
    gang,
    property,
    encoding,
    maxLength,
    maxUnit,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

/** The value DPs an export leaves open. Only the CSV has a unit cell to leave blank. */
function valueGaps(sources, {askUnit = false} = {}) {
  return sources.flatMap((dp) => {
    if (mapped(TYPE_NAMES, dp.type) !== 'value') return [];
    return [
      dp.scale == null && {dp, missing: 'scale'},
      askUnit && dp.unit == null && {dp, missing: 'unit'},
    ].filter(Boolean);
  });
}

/** The longest label an export allows, by DP id. The spec has no such field, so it is only quoted. */
const maxlensOf = (entries) => new Map(entries.filter(([, maxlen]) => maxlen !== undefined));

const refuse = (problem) => {
  throw new SpecError([`${problem} ${ACCEPTED}`], 'The export');
};

function fromThingsModel({services}) {
  const all = (kind) => services.flatMap((service) => service?.[kind] ?? []);
  const sources = all('properties').map((property) => {
    const {type, min, max, scale, step, unit, range} = property?.typeSpec ?? {};
    return {
      id: property?.abilityId, code: property?.code, name: property?.name, access: property?.accessMode,
      type, min, max, scale, step, unit, values: range,
    };
  });
  const skipped = [...all('actions'), ...all('events')].map((ability) => `${ability?.code} (${ability?.abilityId})`);
  const questions = skipped.length
    ? [`The export also has actions or events that were not imported: ${skipped.join(', ')}. Does the device need any of them?`]
    : [];
  const maxlens = maxlensOf(all('properties').map((property) => [property?.abilityId, property?.typeSpec?.maxlen]));
  return {rows: sources.map(datapoint), problems: [], notes: questions, gaps: valueGaps(sources), maxlens};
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

  const maxlens = [];
  const sources = entries.map((entry) => {
    let values = {};
    try {
      values = JSON.parse(entry.values || '{}') ?? {};
    } catch {
      problems.push(`DP ${entry.id} (${entry.code}) has a "values" field that is not valid JSON. Export it again.`);
    }
    const {min, max, scale, step, unit, range, maxlen} = values;
    maxlens.push([entry.id, maxlen]);
    return {...entry, min, max, scale, step, unit, values: range};
  });
  return {rows: sources.map(datapoint), problems, notes: [], gaps: valueGaps(sources), maxlens: maxlensOf(maxlens)};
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
  const lists = [data?.functions, data?.status].filter((list) => list !== undefined);
  if (lists.length && lists.every(Array.isArray)) return fromSpecification(data);
  return refuse('The JSON is not a shape this importer knows.');
}

/**
 * Splits CSV text into rows of cells. A cell is quoted only when a quote is its first character.
 * `unclosed` is the number of the row where a quoted cell starts and never ends.
 */
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quotedFrom = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quotedFrom) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[(i += 1)];
      else quotedFrom = 0;
    } else if (char === '"' && cell === '') quotedFrom = rows.length + 1;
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
  return {rows, unclosed: quotedFrom};
}

function fromCsv(text) {
  const {rows: [header, ...lines], unclosed} = csvRows(text);
  if (header.join(',') !== CSV_COLUMNS.join(',')) {
    if (header.length === 1 && header[0].includes(';')) refuse('This file uses semicolons; save it with commas.');
    refuse(`The CSV header is not the template's (${CSV_COLUMNS.join(',')}).`);
  }
  const problems = unclosed
    ? [`The quoted cell on row ${unclosed} of the CSV is never closed. Add the closing quote.`]
    : [];
  const sources = [];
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
    sources.push(fields);
  });
  const gaps = valueGaps(sources, {askUnit: true});
  return {rows: sources.map(datapoint), problems, notes: [], gaps, maxlens: new Map()};
}

/** The text of an export file. Every other encoding would give a puzzling message later. */
async function readText(file) {
  const bytes = await readFile(file).catch(() => {
    throw new SpecError([`Cannot read ${file}. Check the path and try again.`], 'The import');
  });
  // Text in UTF-16 has a zero byte in every plain Latin letter; no text in UTF-8 has one.
  if (bytes.includes(0)) {
    throw new SpecError([`${file} is not saved as UTF-8; it looks like UTF-16. Save it as UTF-8 and import it again.`], 'The export');
  }
  return bytes.toString('utf8');
}

/** An export as checked datapoints in id order, with what it leaves open. */
export function readExport(text, kind) {
  const source = text.replace(/^\uFEFF/, '');
  const {rows, problems, ...open} = kind === 'csv' ? fromCsv(source) : fromJson(source);
  const all = [...problems, ...datapointProblems(rows)];
  if (all.length) throw new SpecError(all, 'The export');
  return {datapoints: rows.toSorted((a, b) => a.id - b.id), ...open};
}

/**
 * @param {string} text the raw export
 * @param {'json'|'csv'} kind
 * @returns {{datapoints: object[], questions: string[], outcomes: string[]}} `outcomes` says what becomes of
 *   each DP without a question
 * @throws {SpecError} listing every problem in the export
 */
export function importExport(text, kind) {
  const {datapoints, notes, gaps, maxlens} = readExport(text, kind);
  const questions = [...notes, ...valueQuestions(gaps), ...roleQuestions(datapoints, maxlens)];
  return {datapoints, questions, outcomes: outcomesOf(datapoints, questions)};
}

/** The spec that is already there, or null. */
async function oldSpec(specFile, force) {
  const text = await readFile(specFile, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (text === null) return null;
  if (!force) {
    throw new SpecError(
      [
        `${specFile} already exists. Add --force to import the new export into it: ${HAND_FIELDS.join(', ')} ` +
          'and hand-edited names are kept for every DP whose id, code and type are unchanged; a changed range ' +
          'or values list is taken from the new export, and the run lists what changed.',
      ],
      'The import',
    );
  }
  let spec;
  try {
    spec = JSON.parse(text);
  } catch {
    spec = null;
  }
  if (!Array.isArray(spec?.datapoints) || !spec.datapoints.every((dp) => typeof dp === 'object' && dp !== null)) {
    throw new SpecError(
      [`${specFile} cannot be read as a spec, so its hand-set fields cannot be carried over. Correct it, or delete it to start again.`],
      'The import',
    );
  }
  return spec;
}

/** The kept raw exports of a model, newest first. An import leaves one; an older kit could leave two. */
async function rawCopies(root, model) {
  const copies = [];
  for (const kind of ['json', 'csv']) {
    const file = join(root, 'datapoints', 'raw', `${model}.${kind}`);
    const found = await stat(file).catch(() => null);
    if (found) copies.push({file, kind, time: found.mtimeMs});
  }
  return copies.sort((a, b) => b.time - a.time);
}

/**
 * The raw export the kit keeps of a model, as `readExport` gives it, or null when there is none.
 * @throws {Error} when there are two, or the one there cannot be read
 */
export async function keptExport(root, model) {
  const copies = await rawCopies(root, model);
  if (copies.length > 1) {
    throw new Error(`There are two raw exports of ${model} in datapoints/raw. Delete the one that the spec was not made from.`);
  }
  const [copy] = copies;
  return copy ? readExport(await readText(copy.file), copy.kind) : null;
}

/**
 * The export the spec was last made from: the newest kept raw copy. It is unknown when the newer export
 * was saved over that copy.
 */
async function earlierExport(root, model, rawFile) {
  const none = {datapoints: [], notes: []};
  const [newest] = (await rawCopies(root, model)).filter(({file}) => resolve(file) !== resolve(rawFile));
  if (!newest) return none;
  // A copy that no longer reads only means there is nothing to compare with.
  try {
    return readExport(await readText(newest.file), newest.kind);
  } catch {
    return none;
  }
}

const isZigbeeModelQuestion = (question) => /^The Zigbee model \S+ is not TS0601\. /.test(question);

/**
 * What to ask when the Zigbee model says the device is not an all-DP one, as a list. A few all-DP devices have
 * another Zigbee model, so the spec is allowed. Once dealt with, the question returns only with a new Zigbee model.
 */
function zigbeeModelQuestions(model, zigbeeModel, old) {
  if (zigbeeModel === ALL_DP_MODEL || old?.reuse) return [];
  if (old?.zigbeeModel === zigbeeModel && !old.openQuestions?.some(isZigbeeModelQuestion)) return [];
  return [
    `The Zigbee model ${zigbeeModel} is not ${ALL_DP_MODEL}. This kit defines only devices whose every feature is a Tuya DP. ` +
      `Check upstream with npm run check-upstream -- --model ${model}; if the device is not supported there, report it ` +
      'for manual handling and do not build it.',
  ];
}

const TIME_QUESTION =
  'Does the device show or use the time (a clock, a schedule)? If so set "timeSync" to "1970" (as upstream M8Pro) or ' +
  '"2000"; which one is right shows on the device, so the hardware checklist must check the clock. If not, set "timeSync": "off".';

/**
 * The question about the time, as a list. No export says it, so every new all-DP device is asked about; a spec
 * that is there already has the answer, or still has the question.
 */
function timeQuestions(zigbeeModel, old) {
  if (zigbeeModel !== ALL_DP_MODEL || old?.reuse || old?.timeSync !== undefined) return [];
  return old?.zigbeeModel === ALL_DP_MODEL ? [] : [TIME_QUESTION];
}

function fingerprintQuestion(model, {zigbeeModel, manufacturerNames}, {assumed}) {
  return [
    `What are the zigbeeModel and manufacturerName of ${model}? Zigbee2MQTT shows both when the device joins.`,
    manufacturerNames.includes(PLACEHOLDER_MANUFACTURER) &&
      `The manufacturer name ${PLACEHOLDER_MANUFACTURER} in the spec is a placeholder.`,
    assumed && `The Zigbee model ${zigbeeModel} in the spec is an assumption: that every feature of the device is a Tuya DP.`,
    'Until both are known, do not expect the converter to match the real device.',
  ].filter(Boolean).join(' ');
}

/** The fingerprint to write: what the command line gives, else what the spec had. */
function fingerprint(old, zigbeeModel, manufacturers) {
  const given = Boolean(zigbeeModel) || manufacturers.length > 0;
  const complete = Boolean(zigbeeModel) && manufacturers.length > 0;
  let placeholder = !complete;
  if (old) placeholder = given ? old.fingerprintPlaceholder && !complete : old.fingerprintPlaceholder;
  return {
    zigbeeModel: zigbeeModel ?? old?.zigbeeModel ?? ALL_DP_MODEL,
    manufacturerNames: manufacturers.length ? manufacturers : (old?.manufacturerNames ?? [PLACEHOLDER_MANUFACTURER]),
    fingerprintPlaceholder: placeholder,
  };
}

/**
 * Writes datapoints/<model>.json, keeps the raw export beside it, and starts src/devices/<model>.mjs when
 * there is none. With `force`, the export goes into
 * the spec that is there, keeping the developer's work. Nothing is written unless both the export and
 * the resulting spec are sound.
 */
export async function importFile(rawFile, {model, name, zigbeeModel, manufacturers = [], force = false, root = KIT_ROOT}) {
  const modelProblem = modelNameProblem(model);
  if (modelProblem) throw new SpecError([modelProblem], 'The import');

  const extension = extname(rawFile).toLowerCase();
  if (extension !== '.json' && extension !== '.csv') refuse(`${rawFile} is not a .json or .csv file.`);
  const {datapoints, notes, gaps, maxlens} = readExport(await readText(rawFile), extension.slice(1));

  const specFile = join(root, 'datapoints', `${model}.json`);
  const old = await oldSpec(specFile, force);
  let merged = {datapoints, asked: new Set(datapoints.map(({id}) => id)), unchanged: new Set()};
  let earlier = {datapoints: [], notes: []};
  if (old) {
    earlier = await earlierExport(root, model, rawFile);
    merged = mergeDatapoints(old.datapoints, datapoints, earlier.datapoints, gaps);
  }
  const {kept, askAgain} = stillOpen(old?.openQuestions ?? [], merged.unchanged, {notes, prevNotes: earlier.notes});
  const wanted = ({id}) => merged.asked.has(id) || askAgain.has(id);
  const print = fingerprint(old, zigbeeModel, manufacturers);
  const openQuestions = [
    ...new Set([
      ...zigbeeModelQuestions(model, print.zigbeeModel, old),
      ...kept.filter((question) => !isZigbeeModelQuestion(question)),
      ...valueQuestions(gaps.filter(({dp}) => wanted(dp))),
      ...roleQuestions(merged.datapoints, maxlens, wanted),
      ...timeQuestions(print.zigbeeModel, old),
    ]),
  ];

  // The fingerprint question is not saved: "fingerprintPlaceholder" already records it.
  const questions = [...openQuestions];
  if (print.fingerprintPlaceholder) {
    questions.push(fingerprintQuestion(model, print, {assumed: !zigbeeModel && print.zigbeeModel === ALL_DP_MODEL}));
  }

  const {openQuestions: _, datapoints: __, ...top} = old ?? {};
  const spec = validateSpec({
    ...top,
    schema: 1,
    model,
    name: name ?? old?.name ?? model,
    fictional: model.startsWith('example-'),
    tuyaProductId: old?.tuyaProductId ?? null,
    ...print,
    ...(openQuestions.length && {openQuestions}),
    datapoints: merged.datapoints,
  });

  const rawCopy = join(root, 'datapoints', 'raw', `${model}${extension}`);
  await mkdir(join(root, 'datapoints', 'raw'), {recursive: true});
  if (resolve(rawFile) !== resolve(rawCopy)) await copyFile(rawFile, rawCopy);
  await writeFile(specFile, `${JSON.stringify(spec, null, 2)}\n`);
  // Two copies would leave it open which one the spec was made from.
  const deleted = (await rawCopies(root, model)).map(({file}) => file).filter((file) => file !== rawCopy);
  for (const file of deleted) await rm(file);
  const sourceFile = join(root, 'src', 'devices', `${model}.mjs`);
  const sourceWritten = await writeSource(sourceFile, spec);
  // A reused device takes nothing from its datapoints.
  const outcomes = spec.reuse ? [] : outcomesOf(spec.datapoints, openQuestions);
  const changes = old ? merged.changes : [];
  return {specFile, rawCopy, deleted, sourceFile, sourceWritten, questions, openQuestions, outcomes, changes};
}

/** Writes the source file that builds the spec, unless there is one. Returns whether it did. */
async function writeSource(sourceFile, {model, name}) {
  const text =
    `import spec from '../../datapoints/${model}.json' with {type: 'json'};\n` +
    "import {defineTuyaDevice} from '../lib/define.mjs';\n\n" +
    `export default defineTuyaDevice(spec, {description: ${JSON.stringify(name)}});\n`;
  await mkdir(dirname(sourceFile), {recursive: true});
  try {
    await writeFile(sourceFile, text, {flag: 'wx'});
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

const USAGE =
  'Usage: npm run import -- <raw file> --model <model> [--name <text>] [--zigbee-model <id>] ' +
  '[--manufacturer <name> ...] [--force] [--out <kit folder>]';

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
  const rawFile = resolve(from ?? process.cwd(), positionals[0]);
  const {specFile, rawCopy, deleted, sourceFile, sourceWritten, questions, openQuestions, outcomes, changes} = await importFile(rawFile, {
    model: values.model,
    name: values.name,
    zigbeeModel: values['zigbee-model'],
    manufacturers: values.manufacturer,
    force: values.force,
    root: values.out ? resolve(values.out) : KIT_ROOT,
  });
  console.log(`Wrote ${specFile}\nKept the raw export as ${rawCopy}`);
  for (const file of deleted) console.log(`Deleted ${file}, the earlier raw export in the other format.`);
  console.log(sourceWritten ? `Wrote ${sourceFile}, which builds the device from its spec.` : `Kept ${sourceFile} as it is.`);
  for (const change of changes) console.log(change);
  for (const question of questions) console.log(`Ask the developer: ${question}`);
  for (const outcome of outcomes) console.log(outcome);
  if (openQuestions.length) {
    console.log(
      `The questions about the datapoints, the Zigbee model and the time are saved in ${specFile} under "openQuestions". Delete each one once it ` +
        'is answered, also when the answer is no: npm run build skips the model until then.',
    );
  }
  console.log(ROLES_LINE);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
