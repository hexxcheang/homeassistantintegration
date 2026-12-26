// The normalized DP spec (datapoints/<model>.json) and its checker.

export const TYPES = ['bool', 'value', 'enum', 'string', 'raw', 'bitmap'];
export const ACCESS = ['ro', 'wo', 'rw'];
export const ROLES = [
  'switch', 'label', 'scene_label', 'scene', 'backlight', 'power', 'current', 'voltage', 'energy',
  'cover_control', 'cover_position', 'icon',
];
export const LABEL_ENCODINGS = ['utf8-hex4', 'utf8', 'utf8-raw'];

const MAX_UNITS = ['bytes', 'chars'];
const LABEL_ROLES = ['label', 'scene_label'];
const GANG_REQUIRED = ['label', 'scene_label', 'scene'];
const GANG_ALLOWED = ['switch', ...GANG_REQUIRED];
const PLACEHOLDER_MANUFACTURER = '_TZE200_placeholder';
const FICTIONAL_PREFIX = '_TZE200_maxsenex';

export class SpecError extends Error {
  /**
   * @param {string[]} problems every problem found, each a plain sentence
   * @param {string} [subject] what has the problems
   */
  constructor(problems, subject = 'The spec') {
    const count = problems.length === 1 ? '1 problem' : `${problems.length} problems`;
    super(`${subject} has ${count}:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.name = 'SpecError';
    this.problems = problems;
  }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isCount = (value) => Number.isInteger(value) && value >= 1;

/** Models name files and definitions, so they hold nothing a path could be built from. */
export function modelNameProblem(model) {
  if (typeof model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model)) return null;
  return `The model name '${model ?? ''}' is not usable. Use letters, digits, '-', '_' and '.', with no spaces.`;
}

/** The problems within the datapoint list itself. */
export function datapointProblems(datapoints) {
  if (!Array.isArray(datapoints) || datapoints.length === 0) {
    return ['There are no datapoints. List at least one.'];
  }

  const problems = [];
  const ids = new Set();
  const codes = new Map();
  const roles = new Map();
  const properties = new Map();

  datapoints.forEach((dp, index) => {
    if (!isObject(dp)) {
      problems.push(`The datapoint at position ${index + 1} is not an object.`);
      return;
    }
    const hasId = Number.isInteger(dp.id) && dp.id >= 1 && dp.id <= 255;
    const label = hasId ? `DP ${dp.id}` : `The datapoint at position ${index + 1} (${dp.code ?? 'no code'})`;
    const say = (text) => problems.push(`${label} ${text}`);

    if (dp.id === undefined || dp.id === '') say('has no id. Add the DP number.');
    else if (!hasId) say(`has id '${dp.id}'; use a whole number from 1 to 255.`);
    else if (ids.has(dp.id)) problems.push(`DP id ${dp.id} is used twice. Each DP needs its own id.`);
    ids.add(dp.id);

    if (!isText(dp.code)) say('has no code. Add one.');
    else if (codes.has(dp.code)) {
      problems.push(`The code '${dp.code}' is used twice, by ${codes.get(dp.code)} and ${label}. Give each DP its own code.`);
    } else codes.set(dp.code, label);

    if (!isText(dp.name)) say('has no name. Add one.');
    if (!TYPES.includes(dp.type)) say(`has type '${dp.type ?? ''}'; use one of ${TYPES.join(', ')}.`);
    if (!ACCESS.includes(dp.access)) say(`has access '${dp.access ?? ''}'; use one of ${ACCESS.join(', ')}.`);

    if (dp.type === 'value') {
      for (const limit of ['min', 'max']) {
        if (!Number.isFinite(dp[limit])) say(`is a value and needs ${limit}, a number.`);
      }
      if (dp.min > dp.max) say('has a min above its max. Swap or correct them.');
      if (!Number.isInteger(dp.scale) || dp.scale < 0) {
        say('is a value and needs scale, the number of decimal places (0 or more).');
      }
      if (typeof dp.unit !== 'string') say("is a value and needs unit, which may be empty ('').");
    }
    if (dp.type === 'enum') {
      const {values} = dp;
      if (!Array.isArray(values) || values.length === 0 || !values.every(isText) || new Set(values).size !== values.length) {
        say('is an enum and needs values, a list of different names in Tuya number order.');
      }
    }

    const hasRole = dp.role !== undefined;
    if (hasRole && !ROLES.includes(dp.role)) say(`has role '${dp.role}'; use one of ${ROLES.join(', ')}, or none.`);
    if (dp.gang !== undefined && !isCount(dp.gang)) say(`has gang '${dp.gang}'; use a whole number from 1.`);
    if (dp.property !== undefined && !isText(dp.property)) say('has an empty property. Name it or remove it.');

    if (GANG_REQUIRED.includes(dp.role) && dp.gang === undefined) say(`has role ${dp.role} and needs a gang (1 or more).`);
    if (ROLES.includes(dp.role) && !GANG_ALLOWED.includes(dp.role) && dp.gang !== undefined) {
      say(`has role ${dp.role}, which takes no gang. Remove the gang.`);
    }

    if (LABEL_ROLES.includes(dp.role)) {
      if (!LABEL_ENCODINGS.includes(dp.encoding)) {
        say(`is a label and needs encoding, one of ${LABEL_ENCODINGS.join(', ')}.`);
      } else {
        const type = dp.encoding === 'utf8-raw' ? 'raw' : 'string';
        if (dp.type !== type) say(`uses the ${dp.encoding} encoding, which needs a DP of type ${type}.`);
      }
      if (!isCount(dp.maxLength)) say('needs maxLength, a whole number from 1: the longest label the screen takes.');
      if (!MAX_UNITS.includes(dp.maxUnit)) say(`needs maxUnit, one of ${MAX_UNITS.join(', ')}.`);
    }

    if (ROLES.includes(dp.role)) {
      // A cover may take its target on one DP and report where it is on another.
      const side = dp.role === 'cover_position' && dp.access === 'ro' ? 'reports' : 'takes';
      const key = `${dp.role} ${dp.gang ?? ''} ${side}`;
      if (roles.has(key)) {
        const gang = dp.gang === undefined ? '' : ` for gang ${dp.gang}`;
        problems.push(`The role ${dp.role} is used by ${roles.get(key)} and ${label}${gang}. Only one DP can have it.`);
      } else roles.set(key, label);
    } else if (!hasRole) {
      if (dp.gang !== undefined && dp.property === undefined) {
        say('has a gang and no role, so it needs a property, for example "mode".');
      } else {
        const property = `${dp.property ?? dp.code}${dp.gang === undefined ? '' : `_l${dp.gang}`}`;
        if (isText(dp.code) && properties.has(property)) {
          problems.push(`${properties.get(property)} and ${label} would both be the property '${property}'. Change one.`);
        } else properties.set(property, label);
      }
    }
  });

  return problems;
}

/**
 * @param {unknown} spec
 * @returns the spec
 * @throws {SpecError} listing every problem found
 */
export function validateSpec(spec) {
  if (!isObject(spec)) throw new SpecError(['A spec is a JSON object.']);

  const problems = [];
  if (spec.schema !== 1) problems.push('Set "schema" to 1.');
  const modelProblem = modelNameProblem(spec.model);
  if (modelProblem) problems.push(modelProblem);
  if (!isText(spec.name)) problems.push('Set "name" to the device\'s name.');
  if (typeof spec.fictional !== 'boolean') problems.push('Set "fictional" to true or false.');
  if (spec.tuyaProductId !== null && !isText(spec.tuyaProductId)) {
    problems.push('Set "tuyaProductId" to the Tuya product id, or null.');
  }
  if (!isText(spec.zigbeeModel)) problems.push('Set "zigbeeModel", for example "TS0601".');
  if (typeof spec.fingerprintPlaceholder !== 'boolean') {
    problems.push('Set "fingerprintPlaceholder" to true or false.');
  }

  const names = spec.manufacturerNames;
  if (!Array.isArray(names) || names.length === 0 || !names.every(isText)) {
    problems.push('Set "manufacturerNames" to a list with at least one name.');
  } else {
    if (names.includes(PLACEHOLDER_MANUFACTURER) && spec.fingerprintPlaceholder !== true) {
      problems.push(`${PLACEHOLDER_MANUFACTURER} is not a real name. Set "fingerprintPlaceholder" to true.`);
    }
    const mustLookFictional = spec.fictional === true;
    if (mustLookFictional && !names.every((name) => name.startsWith(FICTIONAL_PREFIX))) {
      problems.push(`This spec is fictional, so every manufacturer name must start with ${FICTIONAL_PREFIX}.`);
    }
  }

  problems.push(...datapointProblems(spec.datapoints));

  if (problems.length) {
    throw new SpecError(problems, modelProblem ? 'The spec' : `The spec for ${spec.model}`);
  }
  return spec;
}
