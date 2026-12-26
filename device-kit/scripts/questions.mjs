// What the importer asks the developer. It suggests spec fields from a DP's code and type and never sets
// them: a code is only a hint, and a wrong role makes a wrong entity.
import {LABEL_ENCODINGS, propertyOf, ROLES} from '../src/lib/spec.mjs';

export const ROLES_LINE = `The roles the kit knows: ${ROLES.join(', ')}.`;

const LABEL_FIELDS =
  `"encoding" (${LABEL_ENCODINGS.slice(0, 2).join(' | ')} for a string DP, ${LABEL_ENCODINGS[2]} for a raw DP), ` +
  '"maxLength" (a whole number from 1), "maxUnit" (bytes | chars). "label" is the text the screen shows for a gang\'s ' +
  'switch; "scene_label" is the text it shows for that gang\'s scene button, on devices that have scene buttons';
const COVER_COMMANDS = ['open', 'stop', 'close'];
const READINGS = {cur_power: 'power', cur_current: 'current', cur_voltage: 'voltage', add_ele: 'energy'};

/** "24-27", or "107, 109". */
function idList(ids) {
  const run = ids.every((id, i) => id === ids[0] + i);
  return run && ids.length > 1 ? `${ids[0]}-${ids.at(-1)}` : ids.join(', ');
}

/** "name_1..name_4" where the numbers run on, else every code. */
function codeList(codes) {
  const parts = codes.map((code) => code.match(/^(.*_)(\d+)$/));
  const run = codes.length > 2 && parts.every((p, i) => p && p[1] === parts[0][1] && Number(p[2]) === Number(parts[0][2]) + i);
  return run ? `${codes[0]}..${codes.at(-1)}` : codes.join(', ');
}

/** The DP ids a question of the importer starts with; a developer's own note has none. */
export function idsAsked(question) {
  const list = question.match(/^DPs? ([\d, -]+) \(/)?.[1] ?? '';
  return list.split(', ').filter(Boolean).flatMap((part) => {
    const [from, to = from] = part.split('-').map(Number);
    return Array.from({length: to - from + 1}, (_, i) => from + i);
  });
}

const subject = (dps) =>
  `${dps.length > 1 ? 'DPs' : 'DP'} ${idList(dps.map(({id}) => id))} (${codeList(dps.map(({code}) => code))})`;

/** Groups items by `key`, in the order the keys first appear. */
function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

/** The number a code ends in, as a gang, and what comes before it. */
function numbered(code) {
  const [, prefix, digits] = code.match(/^(.*?)(?:_(\d+))?$/);
  return {prefix: prefix.toLowerCase(), gang: Number(digits) || undefined};
}

const gangList = (entries) => `"gang": ${entries.map(({gang}) => gang).join(', ')}${entries.length > 1 ? ' in that order' : ''}`;

/** What a DP's code and type make it look like, or null. */
function looksLike({code, type, values}, hasSiblings) {
  const name = code.toLowerCase();
  const {prefix, gang} = numbered(code);
  if (type === 'bool' && prefix === 'switch') return 'switch';
  if ((type === 'string' || type === 'raw') && name.includes('name')) return 'label';
  if (name.includes('icon')) return 'icon';
  if (prefix === 'scene' && gang) return 'scene';
  if ((type === 'bool' || type === 'value') && name.startsWith('backlight')) return 'backlight';
  if (type === 'value' && Object.hasOwn(READINGS, name)) return 'reading';
  if (type === 'enum' && name === 'control') {
    const lower = (values ?? []).map((value) => String(value).toLowerCase());
    if (COVER_COMMANDS.every((command) => lower.includes(command))) return 'cover_control';
  }
  if (type === 'value' && (name === 'percent_control' || name === 'percent_state')) return 'cover_position';
  // A raw or bitmap DP without a role is not supported, so a property would do nothing for it.
  if (gang && type !== 'raw' && type !== 'bitmap' && hasSiblings) return 'per_gang';
  return null;
}

const many = (entries) => entries.length > 1;
const each = (entries) => (many(entries) ? ' on each' : '');
const looks = (entries, one, several) => `${subject(entries.map(({dp}) => dp))} ${many(entries) ? `look like ${several}` : `looks like ${one}`}`;

const QUESTIONS = {
  switch(entries, {switches, numberedSwitches}) {
    const [{gang}] = entries;
    const gangs = entries.map((entry) => entry.gang).join(', ');
    if (!gang) {
      const what = looks(entries, 'a switch for the whole device', 'switches for the whole device');
      const master = numberedSwitches
        ? ' A master switch beside gang switches usually stays without a role (it then appears as its own on/off entity).'
        : '';
      return `${what}: if so set "role": "switch"${many(entries) ? ' on one of them' : ''} with no gang.${master}`;
    }
    const what = looks(entries, `the switch of gang ${gang}`, `the switches of gangs ${gangs}`);
    const fields = many(entries) ? `on each, with ${gangList(entries)}` : `, ${gangList(entries)}`;
    const alone = switches === 1 ? ' A device with only one switch needs no "gang".' : '';
    return `${what}: if so set "role": "switch"${many(entries) ? ' ' : ''}${fields}.${alone}`;
  },
  label(entries, {maxlens}) {
    const gang = entries.every((entry) => entry.gang) ? gangList(entries) : '"gang" (a whole number from 1)';
    const said = entries.filter(({dp}) => maxlens.has(dp.id));
    const lengths = new Set(said.map(({dp}) => maxlens.get(dp.id)));
    const quoted =
      lengths.size === 1
        ? [...lengths][0]
        : said.map(({dp}) => `${maxlens.get(dp.id)} (DP ${dp.id})`).join(', ');
    const maxlen = said.length ? ` The export says maxlen ${quoted}.` : '';
    return (
      `${looks(entries, 'a screen label', 'screen labels')}: if so set "role": "label" or "scene_label"${each(entries)}, ` +
      `${gang}, ${LABEL_FIELDS}.${maxlen}`
    );
  },
  scene(entries) {
    const gangs = entries.map((entry) => entry.gang).join(', ');
    const what = looks(entries, `the scene button of gang ${entries[0].gang}`, `the scene buttons of gangs ${gangs}`);
    const fields = many(entries) ? ` on each, with ${gangList(entries)}` : `, ${gangList(entries)}`;
    return `${what}: if so set "role": "scene"${fields}.`;
  },
  icon: (entries) =>
    `${looks(entries, 'an icon', 'icons')}: set "role": "icon"${each(entries)} to record ${many(entries) ? 'them' : 'it'}, ` +
    'with no "gang"; icons are not supported yet.',
  backlight: (entries) =>
    `${looks(entries, 'the backlight', 'backlight settings')}: if so set "role": "backlight"` +
    `${many(entries) ? ' on one of them' : ''}.`,
  reading(entries) {
    const role = READINGS[entries[0].dp.code.toLowerCase()];
    return `${looks(entries, `the ${role} reading`, `${role} readings`)}: if so set "role": "${role}".`;
  },
  cover_control(entries) {
    const exact = entries.every(({dp}) => COVER_COMMANDS.every((command) => dp.values.includes(command)));
    const rename = exact
      ? ''
      : ', write those three "values" in small letters, and add "differsFromExport": ' +
        '{"values": "in small letters, as the kit needs them"}';
    return `${looks(entries, 'the open, stop and close of a cover', 'cover controls')}: if so set "role": "cover_control"${rename}.`;
  },
  cover_position: (entries) =>
    `${looks(entries, 'a cover position', 'cover positions')}: if so set "role": "cover_position"${each(entries)}.`,
  per_gang(entries) {
    const fields = many(entries) ? ` on each, with ${gangList(entries)}` : `, ${gangList(entries)}`;
    return `${looks(entries, 'one setting per gang', 'one setting per gang')}: if so set "property": "${entries[0].prefix}"${fields}.`;
  },
};

// Kinds where codes with different beginnings are asked about separately.
const BY_PREFIX = ['switch', 'label', 'scene', 'per_gang'];

/**
 * One question for each kind of DP that looks as if it needs a role, or a property and a gang.
 * @param {object[]} datapoints in id order
 * @param {Map<number, number>} maxlens the export's own label length, by DP id
 * @param {(dp: object) => boolean} [wanted] limits which DPs are asked about
 */
export function roleQuestions(datapoints, maxlens, wanted = () => true) {
  // A DP that already says what it is, as a CSV row can, is not asked about.
  const open = datapoints.filter(({role, gang, property}) => role === undefined && gang === undefined && property === undefined);
  // Answered DPs still count: a new mode_3 belongs with mode_1 and mode_2.
  const prefixes = datapoints.map(({code}) => numbered(code)).filter(({gang}) => gang);
  const entries = open.map((dp) => {
    const {prefix, gang} = numbered(dp.code);
    const hasSiblings = prefixes.filter((other) => other.prefix === prefix).length > 1;
    return {dp, prefix, gang, kind: looksLike(dp, hasSiblings)};
  });
  const allSwitches = datapoints.filter(({type, code}) => type === 'bool' && numbered(code).prefix === 'switch');
  const switches = allSwitches.length;
  const numberedSwitches = allSwitches.filter(({code}) => numbered(code).gang).length;
  const asked = entries.filter(({kind, dp}) => kind && wanted(dp));
  const key = ({kind, prefix, gang, dp}) => {
    if (kind === 'reading') return dp.code.toLowerCase();
    // A plain switch is not one of the gang switches.
    if (kind === 'switch') return `${kind} ${gang ? 'gang' : 'whole'}`;
    return BY_PREFIX.includes(kind) ? `${kind} ${prefix}` : kind;
  };
  return groupBy(asked, key).map((group) => QUESTIONS[group[0].kind](group, {maxlens, switches, numberedSwitches}));
}

const ACCESS_WORDS = {ro: 'read-only', wo: 'write-only', rw: 'read and write'};

/** What a DP becomes in Home Assistant by its type alone. */
function entityWords({type, access, values}) {
  const only = access === 'ro';
  switch (type) {
    case 'bool':
      return only ? 'a binary sensor' : 'a switch';
    case 'value':
      return only ? 'a number sensor' : 'a number';
    case 'enum':
      if (only) return 'a choice sensor';
      return values.length === 1 ? 'a button' : 'a choice';
    default:
      return only ? 'a text sensor' : 'a text field';
  }
}

function outcome(dp) {
  const {role, gang, type} = dp;
  if (role === 'icon') return 'its role is icon. Icons are not supported yet, so it will not appear in Home Assistant.';
  if (role === 'scene') return `its role is scene. It will appear as the trigger scene_${gang}.`;
  if (role === 'cover_control' || role === 'cover_position') return `its role is ${role}. It will appear as part of the cover.`;
  if (role) return `its role is ${role}. It will appear as ${propertyOf(dp)}.`;
  if (type === 'raw' || type === 'bitmap') return 'no role is set, so it will not appear in Home Assistant.';
  const appears = `It will appear as ${entityWords(dp)} named ${propertyOf(dp)}.`;
  return dp.property === undefined ? `no role fits. ${appears} Set "property" to rename it.` : `no role is set. ${appears}`;
}

/**
 * One line for each DP that no question is about, saying what it will become.
 * @param {object[]} datapoints
 * @param {string[]} questions the questions that are open
 */
export function outcomesOf(datapoints, questions) {
  const asked = new Set(questions.flatMap(idsAsked));
  return datapoints
    .filter(({id}) => !asked.has(id))
    .map((dp) => `DP ${dp.id} (${dp.code}), ${dp.type}, ${ACCESS_WORDS[dp.access]}: ${outcome(dp)}`);
}

/** @param {{dp: {id: number, code: string}, missing: 'scale'|'unit'}[]} gaps value DPs an export leaves open */
export function valueQuestions(gaps) {
  return ['scale', 'unit'].flatMap((missing) => {
    const dps = gaps.filter((gap) => gap.missing === missing).map(({dp}) => dp);
    if (!dps.length) return [];
    const have = dps.length > 1 ? 'have' : 'has';
    const ask = {
      scale: `is ${dps.length > 1 ? 'each' : 'its'} value shifted by any decimal places?`,
      unit: 'which unit is it, or does it have none?',
    }[missing];
    return [`${subject(dps)} ${have} no ${missing} in the export: ${ask}`];
  });
}
