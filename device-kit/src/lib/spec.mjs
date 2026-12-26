// The normalized DP spec (datapoints/<model>.json) and its checker.

/** The fields of a spec, and of each entry of its "datapoints". The README explains them, and a test compares the two. */
export const SPEC_FIELDS = [
  'schema', 'model', 'name', 'fictional', 'tuyaProductId', 'zigbeeModel', 'manufacturerNames', 'fingerprintPlaceholder',
  'timeSync', 'openQuestions', 'reuse', 'datapoints',
];
export const DATAPOINT_FIELDS = [
  'id', 'code', 'name', 'type', 'access', 'min', 'max', 'scale', 'step', 'unit', 'values', 'role', 'gang', 'property',
  'encoding', 'maxLength', 'maxUnit', 'differsFromExport',
];

export const TYPES = ['bool', 'value', 'enum', 'string', 'raw', 'bitmap'];
export const ACCESS = ['ro', 'wo', 'rw'];
export const ROLES = [
  'switch', 'label', 'scene_label', 'scene', 'backlight', 'power', 'current', 'voltage', 'energy',
  'cover_control', 'cover_position', 'icon',
];
export const LABEL_ENCODINGS = ['utf8-hex4', 'utf8', 'utf8-raw'];
// The year the seconds count from in the answer to a device that asks for the time, or no answer.
export const TIME_SYNCS = ['1970', '2000', 'off'];

/** What a DP's "differsFromExport" may name: the fields that an export gives. */
export const COMPARED_FIELDS = ['id', 'code', 'type', 'access', 'min', 'max', 'scale', 'step', 'unit', 'values'];

export const MAX_UNITS = ['bytes', 'chars'];
const LABEL_ROLES = ['label', 'scene_label'];
const GANG_REQUIRED = ['label', 'scene_label', 'scene'];
const GANG_ALLOWED = ['switch', ...GANG_REQUIRED];
// The DP types a role can be made from. Labels depend on their encoding; a scene or an icon takes any type.
export const ROLE_TYPES = {
  switch: ['bool'],
  backlight: ['bool', 'value'],
  power: ['value'],
  current: ['value'],
  voltage: ['value'],
  energy: ['value'],
  cover_control: ['enum'],
  cover_position: ['value'],
};
const COVER_COMMANDS = ['open', 'stop', 'close'];
const ROLE_PROPERTIES = {
  switch: 'state',
  label: 'name',
  scene_label: 'scene_name',
  scene: 'action',
  cover_control: 'state',
  cover_position: 'position',
};
// Several DPs may give these one property; which DPs may have the role at all is checked on its own.
const SHARED_PROPERTY_ROLES = ['scene', 'cover_position'];
const UNSUPPORTED_TYPES = ['raw', 'bitmap'];
// Keys that ZHC's own converters take before the datapoints one: a DP named 'reset' would send a factory reset.
const RESERVED_PROPERTIES = [
  'scene_store', 'scene_recall', 'scene_add', 'scene_remove', 'scene_remove_all', 'scene_rename',
  'read', 'write', 'command', 'reset', 'zclcommand',
];
/** The Zigbee model of a device whose every feature is a Tuya DP. */
export const ALL_DP_MODEL = 'TS0601';
export const PLACEHOLDER_MANUFACTURER = '_TZE200_placeholder';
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
const hasSpace = (text) => /\s/.test(text);
const spaceProblem = (what, text) => `The ${what} "${text}" has a space in it. Write it exactly as Zigbee2MQTT shows it.`;
const isCount = (value) => Number.isInteger(value) && value >= 1;

/** Models name files and definitions, so they hold nothing a path could be built from. */
export function modelNameProblem(model) {
  if (typeof model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model)) return null;
  return `The model name '${model ?? ''}' is not usable. Use letters, digits, '-', '_' and '.', with no spaces.`;
}

/** A DP's property before any gang is added, or null for a DP the kit cannot support yet. */
export function propertyName({role, type, property, code}) {
  if (role === 'icon') return null;
  if (role !== undefined) return ROLE_PROPERTIES[role] ?? role;
  return UNSUPPORTED_TYPES.includes(type) ? null : (property ?? code);
}

/** The property a DP has in Zigbee2MQTT, or null. All scenes share one, whatever their gang. */
export function propertyOf(dp) {
  const name = propertyName(dp);
  return name === null || dp.gang === undefined || dp.role === 'scene' ? name : `${name}_l${dp.gang}`;
}

/** The problems of a DP's "differsFromExport", worded to follow the DP's name. */
function differenceProblems(differences) {
  if (differences === undefined) return [];
  if (!isObject(differences) || Object.keys(differences).length === 0) {
    return ['has a "differsFromExport" that is not {"<field>": "<reason>"}. Correct it, or remove it.'];
  }
  return Object.entries(differences).flatMap(([field, reason]) => {
    if (!COMPARED_FIELDS.includes(field)) {
      return [`has "differsFromExport" for '${field}'; use one of ${COMPARED_FIELDS.join(', ')}.`];
    }
    return isText(reason) ? [] : [`has "differsFromExport" without a reason for ${field}. Say in a sentence why it differs.`];
  });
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
      if (dp.step !== undefined && !isCount(dp.step)) say(`has step '${dp.step}'; use a whole number from 1, or remove it.`);
      if (typeof dp.unit !== 'string') say("is a value and needs unit, which may be empty ('').");
    }
    if (dp.type === 'enum') {
      const {values} = dp;
      if (!Array.isArray(values) || values.length === 0 || !values.every(isText) || new Set(values).size !== values.length) {
        say('is an enum and needs values, a list of different names in Tuya number order.');
      }
    }

    differenceProblems(dp.differsFromExport).forEach(say);

    const hasRole = dp.role !== undefined;
    if (hasRole && !ROLES.includes(dp.role)) say(`has role '${dp.role}'; use one of ${ROLES.join(', ')}, or none.`);
    if (dp.gang !== undefined && !isCount(dp.gang)) say(`has gang '${dp.gang}'; use a whole number from 1.`);
    if (dp.property !== undefined && !isText(dp.property)) say('has an empty property. Name it or remove it.');

    if (GANG_REQUIRED.includes(dp.role) && dp.gang === undefined) say(`has role ${dp.role} and needs a gang (1 or more).`);
    if (ROLES.includes(dp.role) && !GANG_ALLOWED.includes(dp.role) && dp.gang !== undefined) {
      say(`has role ${dp.role}, which takes no gang. Remove the gang.`);
    }

    if (TYPES.includes(dp.type) && Object.hasOwn(ROLE_TYPES, dp.role) && !ROLE_TYPES[dp.role].includes(dp.type)) {
      say(`has role ${dp.role}, which needs a DP of type ${ROLE_TYPES[dp.role].join(' or ')}, not ${dp.type}.`);
    } else if (
      dp.role === 'cover_control' && Array.isArray(dp.values) &&
      !COVER_COMMANDS.every((command) => dp.values.includes(command))
    ) {
      say("has role cover_control and needs the values open, stop and close. Name them so, in the DP's own order.");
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

    let roleTaken = false;
    // Icons are only recorded, so several DPs may have the role. None of them carries a gang.
    if (ROLES.includes(dp.role) && dp.role !== 'icon') {
      // A cover may take its target on one DP and report where it is on another.
      const side = dp.role === 'cover_position' && dp.access === 'ro' ? 'reports' : 'takes';
      const key = `${dp.role} ${dp.gang ?? ''} ${side}`;
      roleTaken = roles.has(key);
      if (roleTaken) {
        const gang = dp.gang === undefined ? '' : ` for gang ${dp.gang}`;
        problems.push(`The role ${dp.role} is used by ${roles.get(key)} and ${label}${gang}. Only one DP can have it.`);
      } else roles.set(key, label);
    }

    if (!hasRole && dp.gang !== undefined && dp.property === undefined) {
      say('has a gang and no role, so it needs a property, for example "mode".');
      return;
    }
    if (roleTaken || (hasRole ? !ROLES.includes(dp.role) : !isText(dp.property ?? dp.code))) return;
    const property = propertyOf(dp);
    if (property === null) return;
    const name = propertyName(dp);
    if (RESERVED_PROPERTIES.includes(name)) {
      say(
        `would be the property '${name}', which Zigbee2MQTT keeps for itself. ` +
          'Give it another "property", or another code where the export has no property.',
      );
    }
    const owner = properties.get(property);
    if (!owner) properties.set(property, {label, role: dp.role});
    else if (owner.role !== dp.role || !SHARED_PROPERTY_ROLES.includes(dp.role)) {
      problems.push(`${owner.label} and ${label} would both be the property '${property}'. Give one another role or property.`);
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
  else if (hasSpace(spec.zigbeeModel)) problems.push(spaceProblem('Zigbee model', spec.zigbeeModel));
  if (typeof spec.fingerprintPlaceholder !== 'boolean') {
    problems.push('Set "fingerprintPlaceholder" to true or false.');
  }

  const names = spec.manufacturerNames;
  if (!Array.isArray(names) || names.length === 0 || !names.every(isText)) {
    problems.push('Set "manufacturerNames" to a list with at least one name.');
  } else {
    problems.push(...names.filter(hasSpace).map((name) => spaceProblem('manufacturer name', name)));
    if (names.includes(PLACEHOLDER_MANUFACTURER) && spec.fingerprintPlaceholder !== true) {
      problems.push(`${PLACEHOLDER_MANUFACTURER} is not a real name. Set "fingerprintPlaceholder" to true.`);
    }
    // A reused device needs the name upstream knows, or there is nothing to find.
    const mustLookFictional = spec.fictional === true && spec.reuse === undefined;
    if (mustLookFictional && !names.every((name) => name.startsWith(FICTIONAL_PREFIX))) {
      problems.push(`This spec is fictional, so every manufacturer name must start with ${FICTIONAL_PREFIX}.`);
    }
  }

  if (spec.timeSync !== undefined && !TIME_SYNCS.includes(spec.timeSync)) {
    problems.push('Set "timeSync" to "1970", "2000" or "off", or remove it.');
  }

  const {openQuestions = []} = spec;
  if (!Array.isArray(openQuestions) || !openQuestions.every(isText)) {
    problems.push('Set "openQuestions" to a list of questions, or remove it.');
  }

  const {reuse} = spec;
  if (reuse !== undefined && !(isObject(reuse) && isText(reuse.vendor) && isText(reuse.model))) {
    problems.push('Set "reuse" to {"vendor": …, "model": …}, the names npm run check-upstream gives, or remove it.');
  }
  // A reused device takes everything from upstream, so it needs no datapoints of its own.
  if (reuse === undefined || spec.datapoints !== undefined) problems.push(...datapointProblems(spec.datapoints));

  if (problems.length) {
    throw new SpecError(problems, modelProblem ? 'The spec' : `The spec for ${spec.model}`);
  }
  return spec;
}
