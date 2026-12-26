// What each datapoint of a spec becomes: its expose, its property and its ZHC value converter.
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import * as tuya from 'zigbee-herdsman-converters/lib/tuya';
import {labelConverter} from './labels.mjs';

const {access: ea, presets: e} = exposes;
const {onOff, coverPosition, static: always} = tuya.valueConverter;
const {divideBy, lookup} = tuya.valueConverterBasic;

const ACCESS = {ro: ea.STATE, rw: ea.STATE_SET, wo: ea.SET};
const canSet = ({access}) => access !== 'ro';
const canReport = ({access}) => access !== 'wo';

const ROLE_TYPES = {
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

// Keys that ZHC's own converters take before the datapoints one: a DP named 'reset' would send a factory reset.
const RESERVED_PROPERTIES = [
  'scene_store', 'scene_recall', 'scene_add', 'scene_remove', 'scene_remove_all', 'scene_rename',
  'read', 'write', 'command', 'reset', 'zclcommand',
];

// Tuya's spelling of a unit, where Home Assistant only knows another.
const UNITS = {'kW·h': 'kWh', '℃': '°C'};

const scaled = ({scale}, number) => number / 10 ** scale;
const withUnit = (expose, {unit}) => (unit ? expose.withUnit(UNITS[unit] ?? unit) : expose);

/** The names in Tuya's number order, as ZHC's lookup wants them. */
const enumLookup = (names) => lookup(Object.fromEntries(names.map((name, index) => [name, tuya.enum(index)])));

/** ZHC would cut a character above 0xFF down to one byte without a word. */
const plainText = ({id, code}) => ({
  to: (value) => {
    const text = String(value);
    if (/[^\0-\xff]/.test(text)) {
      throw new Error(`"${text}" has a character DP ${id} (${code}) cannot carry. Use plain Latin letters.`);
    }
    return text;
  },
  from: (value) => value,
});

/** The expose and converter that a DP's type alone calls for, or null when the kit cannot support it yet. */
function byType(dp, name) {
  const access = ACCESS[dp.access];
  switch (dp.type) {
    case 'bool':
      return {expose: e.binary(name, access, 'ON', 'OFF'), converter: onOff};
    case 'value': {
      const expose = e
        .numeric(name, access)
        .withValueMin(scaled(dp, dp.min))
        .withValueMax(scaled(dp, dp.max))
        .withValueStep(scaled(dp, 1));
      return {expose: withUnit(expose, dp), converter: divideBy(10 ** dp.scale)};
    }
    case 'enum':
      return {expose: e.enum(name, access, dp.values), converter: enumLookup(dp.values)};
    case 'string':
      return {expose: e.text(name, access), converter: plainText(dp)};
    default:
      return null;
  }
}

function setFeatureAccess(expose, name, access) {
  // ZHC refuses to set the access a feature already has.
  if (expose.features.find((feature) => feature.name === name).access !== access) expose.setAccess(name, access);
  return expose;
}

function switchExpose({access}) {
  return setFeatureAccess(tuya.exposes.switch(), 'state', ACCESS[access]);
}

const measurement = (dp) => ({
  expose: withUnit(e[dp.role]().withAccess(ACCESS[dp.access]), dp),
  converter: divideBy(10 ** dp.scale),
});

const label = (name) => (dp) => ({
  expose: e.text(name, ACCESS[dp.access]).withDescription(dp.name),
  converter: labelConverter(dp),
});

const ROLE_PARTS = {
  switch: (dp) => ({expose: switchExpose(dp), converter: onOff}),
  label: label('name'),
  scene_label: label('scene_name'),
  backlight: (dp) => byType(dp, 'backlight'),
  power: measurement,
  current: measurement,
  voltage: measurement,
  energy: measurement,
};

/** The property of a DP without a role, before any gang is added. */
const plainName = ({property, code}) => property ?? code;

function problemOf(dp) {
  if (!dp.role) {
    const name = plainName(dp);
    if (!RESERVED_PROPERTIES.includes(name)) return null;
    return (
      `DP ${dp.id} (${dp.code}) would be the property '${name}', which Zigbee2MQTT keeps for itself. ` +
      'Give the DP another property.'
    );
  }
  const types = ROLE_TYPES[dp.role];
  const subject = `DP ${dp.id} (${dp.code}) has role ${dp.role}`;
  if (types && !types.includes(dp.type)) {
    return `${subject}, which needs a DP of type ${types.join(' or ')}, not ${dp.type}.`;
  }
  if (dp.role === 'cover_control' && !COVER_COMMANDS.every((command) => dp.values.includes(command))) {
    return `${subject} and needs the values open, stop and close. Name them so, in the DP's own order.`;
  }
  return null;
}

/** One expose for all cover DPs, limited to what they can do. */
function coverExposes(datapoints) {
  const control = datapoints.find(({role}) => role === 'cover_control');
  const positions = datapoints.filter(({role}) => role === 'cover_position');
  if (!control && positions.length === 0) return [];

  const expose = e.cover_position();
  // A position report updates state too, so state can be read whenever there is a position.
  const stateReports = positions.length > 0 || canReport(control);
  setFeatureAccess(expose, 'state', (stateReports ? ea.STATE : 0) | (control && canSet(control) ? ea.SET : 0));
  if (positions.length === 0) return [expose.removeFeature('position')];
  return [setFeatureAccess(expose, 'position', positions.some(canSet) ? ea.STATE_SET : ea.STATE)];
}

/** ZHC's cover position converter, which also keeps state in step, on a DP with decimal places. */
function positionConverter({scale}) {
  const divide = divideBy(10 ** scale);
  return {
    to: (value, meta) => divide.to(coverPosition.to(value, meta)),
    from: (value, ...context) => coverPosition.from(divide.from(value), ...context),
  };
}

function row(dp, property, {to, from}, {reports = canReport(dp)} = {}) {
  return [dp.id, property, {...(to && canSet(dp) && {to}), ...(from && reports && {from})}];
}

/** A property may come from several DPs only when they are scenes, or the two sides of a cover position. */
const SHARED_ROLES = ['scene', 'cover_position'];

function propertyProblems(datapoints, rows) {
  const owners = new Map();
  const problems = [];
  for (const [id, property] of rows) {
    const dp = datapoints.find((candidate) => candidate.id === id);
    const owner = owners.get(property);
    if (!owner) owners.set(property, dp);
    else if (owner.role !== dp.role || !SHARED_ROLES.includes(dp.role)) {
      problems.push(
        `DP ${owner.id} (${owner.code}) and DP ${dp.id} (${dp.code}) would both be the property '${property}'. ` +
          'Give one another role or property.',
      );
    }
  }
  return problems;
}

/**
 * The exposes and `tuyaDatapoints` rows for a checked spec's datapoints. A DP the kit cannot support yet
 * (an icon, or a raw or bitmap DP without a role) gives neither.
 */
export function describeDatapoints(datapoints) {
  const unfit = datapoints.map(problemOf).filter(Boolean);
  if (unfit.length) return {exposes: [], rows: [], problems: unfit};

  const found = coverExposes(datapoints);
  const rows = [];
  const scenes = [];

  for (const dp of datapoints) {
    if (dp.role === 'icon') continue;
    if (dp.role === 'scene') {
      const action = `scene_${dp.gang}`;
      scenes.push(action);
      // A scene button exists only to report, whatever access the export gave it.
      rows.push(row(dp, 'action', always(action), {reports: true}));
    } else if (dp.role === 'cover_control') {
      rows.push(row(dp, 'state', enumLookup(dp.values.map((value) => value.toUpperCase()))));
    } else if (dp.role === 'cover_position') {
      const position = row(dp, 'position', positionConverter(dp), {reports: true});
      // ZHC sends a set to the first row with the property, so the writable DP comes first.
      if (canSet(dp)) rows.unshift(position);
      else rows.push(position);
    } else {
      const part = dp.role ? ROLE_PARTS[dp.role](dp) : byType(dp, plainName(dp));
      if (!part) continue;
      const {expose, converter} = part;
      if (!dp.role) expose.withDescription(dp.name);
      const name = expose.type === 'switch' ? 'state' : expose.name;
      const endpoint = dp.gang && `l${dp.gang}`;
      found.push(endpoint ? expose.withEndpoint(endpoint) : expose);
      rows.push(row(dp, [name, endpoint].filter(Boolean).join('_'), converter));
    }
  }
  if (scenes.length) found.push(e.action(scenes));

  return {exposes: found, rows, problems: propertyProblems(datapoints, rows)};
}
