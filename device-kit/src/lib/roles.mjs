// What each datapoint of a spec becomes: its expose, its property and its ZHC value converter.
import * as exposes from 'zigbee-herdsman-converters/lib/exposes';
import * as tuya from 'zigbee-herdsman-converters/lib/tuya';
import {asText, labelConverter, shown} from './labels.mjs';
import {propertyName, propertyOf} from './spec.mjs';

const {access: ea, presets: e} = exposes;
const {onOff, coverPosition, static: always} = tuya.valueConverter;
const {divideBy, lookup} = tuya.valueConverterBasic;

const ACCESS = {ro: ea.STATE, rw: ea.STATE_SET, wo: ea.SET};
const canSet = ({access}) => access !== 'ro';
const canReport = ({access}) => access !== 'wo';

// Tuya's spelling of a unit, where Home Assistant only knows another.
const UNITS = {'kW·h': 'kWh', '℃': '°C'};

const scaled = ({scale}, number) => number / 10 ** scale;
const withUnit = (expose, {unit}) => (unit ? expose.withUnit(UNITS[unit] ?? unit) : expose);

/** What an enum gives for an index the spec does not list. */
const UNLISTED = Symbol('unlisted');

/** The names in Tuya's number order, as ZHC's lookup wants them. */
const enumLookup = (names) =>
  lookup(Object.fromEntries(names.map((name, index) => [name, tuya.enum(index)])), UNLISTED);

/** ZHC would cut a character above 0xFF down to one byte without a word. */
const plainText = (dp) => ({
  to: (value) => {
    const text = asText(value, `'${propertyOf(dp)}' (DP ${dp.id})`);
    if (/[^\0-\xff]/.test(text)) {
      throw new Error(`"${text}" has a character DP ${dp.id} (${dp.code}) cannot carry. Use plain Latin letters.`);
    }
    return text;
  },
  from: (value) => value,
});

/** ZHC would send whatever arithmetic makes of a value that is no number, and ignores the limits and the step. */
function assertAllowed(dp, value) {
  const raw = value * 10 ** dp.scale;
  // Decimal places leave noise such as 0.30000000000000004, far below the DP's own step of 1.
  const noise = 1e-6;
  const subject = `'${propertyOf(dp)}' (DP ${dp.id})`;
  if (!(Number.isFinite(value) && raw >= dp.min - noise && raw <= dp.max + noise)) {
    throw new Error(
      `${subject} takes a number from ${scaled(dp, dp.min)} to ${scaled(dp, dp.max)}, not ${shown(value)}.`,
    );
  }
  if (dp.step === undefined) return;
  // Steps count from the minimum, as a number field in a browser counts them.
  const offset = raw - dp.min;
  if (Math.abs(offset - Math.round(offset / dp.step) * dp.step) <= noise) return;
  throw new Error(
    `${subject} goes in steps of ${scaled(dp, dp.step)} from ${scaled(dp, dp.min)}, so it cannot be ${shown(value)}.`,
  );
}

/** The DP's number with its decimal places, refusing a set outside the spec's limits or between its steps. */
function numberConverter(dp) {
  const {to, from} = divideBy(10 ** dp.scale);
  return {
    to: (value) => {
      assertAllowed(dp, value);
      return to(value);
    },
    from,
  };
}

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
        .withValueStep(scaled(dp, dp.step ?? 1));
      return {expose: withUnit(expose, dp), converter: numberConverter(dp)};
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
  converter: numberConverter(dp),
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
function positionConverter(dp) {
  const divide = divideBy(10 ** dp.scale);
  return {
    to: (value, meta) => {
      assertAllowed(dp, value);
      return divide.to(coverPosition.to(value, meta));
    },
    from: (value, ...context) => coverPosition.from(divide.from(value), ...context),
  };
}

function row(dp, {to, from}, {reports = canReport(dp)} = {}) {
  return [dp.id, propertyOf(dp), {...(to && canSet(dp) && {to}), ...(from && reports && {from})}];
}

/**
 * An enum's rows. ZHC reads a DP through its first row; one without a property may give no state at all,
 * so an index the spec does not list is ignored instead of failing the whole report.
 */
function enumRows(dp, {to, from}) {
  const property = propertyOf(dp);
  const read = (...args) => {
    const value = from(...args);
    return value === UNLISTED ? {} : {[property]: value};
  };
  return [...(canReport(dp) ? [[dp.id, null, {from: read}]] : []), ...(canSet(dp) ? [[dp.id, property, {to}]] : [])];
}


/**
 * The exposes and `tuyaDatapoints` rows for a checked spec's datapoints. A DP the kit cannot support yet
 * (an icon, or a raw or bitmap DP without a role) gives neither.
 */
export function describeDatapoints(datapoints) {
  const found = coverExposes(datapoints);
  const rows = [];
  const scenes = [];

  for (const dp of datapoints) {
    if (dp.role === 'icon') continue;
    if (dp.role === 'scene') {
      const action = `scene_${dp.gang}`;
      scenes.push(action);
      // A scene button exists only to report, whatever access the export gave it.
      rows.push(row(dp, always(action), {reports: true}));
    } else if (dp.role === 'cover_control') {
      rows.push(...enumRows(dp, enumLookup(dp.values.map((value) => value.toUpperCase()))));
    } else if (dp.role === 'cover_position') {
      const position = row(dp, positionConverter(dp), {reports: true});
      // ZHC sends a set to the first row with the property, so the writable DP comes first.
      if (canSet(dp)) rows.unshift(position);
      else rows.push(position);
    } else {
      const part = dp.role ? ROLE_PARTS[dp.role](dp) : byType(dp, propertyName(dp));
      if (!part) continue;
      const {expose, converter} = part;
      if (!dp.role) expose.withDescription(dp.name);
      found.push(dp.gang ? expose.withEndpoint(`l${dp.gang}`) : expose);
      rows.push(...(dp.type === 'enum' ? enumRows(dp, converter) : [row(dp, converter)]));
    }
  }
  if (scenes.length) found.push(e.action(scenes));

  return {exposes: found, rows};
}
