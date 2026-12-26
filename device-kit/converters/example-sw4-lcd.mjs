// Maxsen example-sw4-lcd — built from datapoints/example-sw4-lcd.json. Do not edit; run npm run build.

// datapoints/example-sw4-lcd.json
var example_sw4_lcd_default = {
  schema: 1,
  model: "example-sw4-lcd",
  name: "Example 4-gang screen switch",
  fictional: true,
  tuyaProductId: null,
  zigbeeModel: "TS0601",
  manufacturerNames: [
    "_TZE200_maxsenex1"
  ],
  fingerprintPlaceholder: false,
  timeSync: "1970",
  datapoints: [
    {
      id: 1,
      code: "scene_1",
      name: "Scene 1",
      type: "enum",
      access: "ro",
      values: [
        "scene"
      ],
      role: "scene",
      gang: 1
    },
    {
      id: 2,
      code: "scene_2",
      name: "Scene 2",
      type: "enum",
      access: "ro",
      values: [
        "scene"
      ],
      role: "scene",
      gang: 2
    },
    {
      id: 3,
      code: "scene_3",
      name: "Scene 3",
      type: "enum",
      access: "ro",
      values: [
        "scene"
      ],
      role: "scene",
      gang: 3
    },
    {
      id: 4,
      code: "scene_4",
      name: "Scene 4",
      type: "enum",
      access: "ro",
      values: [
        "scene"
      ],
      role: "scene",
      gang: 4
    },
    {
      id: 18,
      code: "mode_1",
      name: "Mode 1",
      type: "enum",
      access: "rw",
      values: [
        "switch",
        "scene"
      ],
      gang: 1,
      property: "mode"
    },
    {
      id: 19,
      code: "mode_2",
      name: "Mode 2",
      type: "enum",
      access: "rw",
      values: [
        "switch",
        "scene"
      ],
      gang: 2,
      property: "mode"
    },
    {
      id: 20,
      code: "mode_3",
      name: "Mode 3",
      type: "enum",
      access: "rw",
      values: [
        "switch",
        "scene"
      ],
      gang: 3,
      property: "mode"
    },
    {
      id: 21,
      code: "mode_4",
      name: "Mode 4",
      type: "enum",
      access: "rw",
      values: [
        "switch",
        "scene"
      ],
      gang: 4,
      property: "mode"
    },
    {
      id: 24,
      code: "switch_1",
      name: "Switch 1",
      type: "bool",
      access: "rw",
      role: "switch",
      gang: 1
    },
    {
      id: 25,
      code: "switch_2",
      name: "Switch 2",
      type: "bool",
      access: "rw",
      role: "switch",
      gang: 2
    },
    {
      id: 26,
      code: "switch_3",
      name: "Switch 3",
      type: "bool",
      access: "rw",
      role: "switch",
      gang: 3
    },
    {
      id: 27,
      code: "switch_4",
      name: "Switch 4",
      type: "bool",
      access: "rw",
      role: "switch",
      gang: 4
    },
    {
      id: 37,
      code: "indicator",
      name: "Indicator light",
      type: "enum",
      access: "rw",
      values: [
        "status",
        "position",
        "off"
      ]
    },
    {
      id: 101,
      code: "backlight",
      name: "Backlight",
      type: "bool",
      access: "rw",
      role: "backlight"
    },
    {
      id: 103,
      code: "name_1",
      name: "Switch 1 name",
      type: "string",
      access: "rw",
      role: "label",
      gang: 1,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 104,
      code: "name_2",
      name: "Switch 2 name",
      type: "string",
      access: "rw",
      role: "label",
      gang: 2,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 105,
      code: "name_3",
      name: "Switch 3 name",
      type: "string",
      access: "rw",
      role: "label",
      gang: 3,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 106,
      code: "name_4",
      name: "Switch 4 name",
      type: "string",
      access: "rw",
      role: "label",
      gang: 4,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 107,
      code: "scene_name_1",
      name: "Scene 1 name",
      type: "string",
      access: "rw",
      role: "scene_label",
      gang: 1,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 108,
      code: "scene_name_2",
      name: "Scene 2 name",
      type: "string",
      access: "rw",
      role: "scene_label",
      gang: 2,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 109,
      code: "scene_name_3",
      name: "Scene 3 name",
      type: "string",
      access: "rw",
      role: "scene_label",
      gang: 3,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 110,
      code: "scene_name_4",
      name: "Scene 4 name",
      type: "string",
      access: "rw",
      role: "scene_label",
      gang: 4,
      encoding: "utf8-hex4",
      maxLength: 12,
      maxUnit: "bytes"
    },
    {
      id: 111,
      code: "icon",
      name: "Screen icons",
      type: "raw",
      access: "rw",
      role: "icon"
    }
  ]
};

// src/lib/define.mjs
import * as m from "zigbee-herdsman-converters/lib/modernExtend";
import * as tuya2 from "zigbee-herdsman-converters/lib/tuya";

// src/lib/roles.mjs
import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as tuya from "zigbee-herdsman-converters/lib/tuya";

// src/lib/labels.mjs
var shown = (value) => typeof value === "number" ? String(value) : JSON.stringify(value) ?? String(value);
function asText(value, subject) {
  if (typeof value === "string" || Number.isFinite(value)) return String(value);
  throw new Error(`${subject} must be text, not ${shown(value)}.`);
}
var toByteString = (bytes) => bytes.toString("latin1");
function bytesOf(wire) {
  if (wire == null) return Buffer.alloc(0);
  return typeof wire === "object" ? Buffer.from(wire) : Buffer.from(String(wire), "latin1");
}
function fromHex4(wire) {
  const [digits] = toByteString(bytesOf(wire)).match(/^(?:00[0-9a-f]{2})*/i);
  return Buffer.from(digits.match(/.{4}/g)?.map((group) => Number.parseInt(group, 16)) ?? []);
}
var ENCODINGS = {
  // The encoding of ZHC's own M8Pro screen switch.
  "utf8-hex4": {
    pack: (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(4, "0")).join(""),
    unpack: fromHex4
  },
  utf8: { pack: toByteString, unpack: bytesOf },
  // ZHC sends an array as a raw DP.
  "utf8-raw": { pack: (bytes) => [...bytes], unpack: bytesOf }
};
function labelConverter({ encoding, maxLength, maxUnit }) {
  const { pack, unpack } = ENCODINGS[encoding];
  return {
    to: (value) => {
      const text = asText(value, "The label");
      const bytes = Buffer.from(text, "utf8");
      const length = maxUnit === "bytes" ? bytes.length : [...text].length;
      if (length > maxLength) {
        throw new Error(`The label "${text}" is too long: this device allows ${maxLength} ${maxUnit}.`);
      }
      return pack(bytes);
    },
    // With `stream`, a character cut off at the end is left out instead of shown as a replacement mark.
    from: (wire) => new TextDecoder().decode(unpack(wire), { stream: true })
  };
}

// src/lib/spec.mjs
var TYPES = ["bool", "value", "enum", "string", "raw", "bitmap"];
var ACCESS = ["ro", "wo", "rw"];
var ROLES = [
  "switch",
  "label",
  "scene_label",
  "scene",
  "backlight",
  "power",
  "current",
  "voltage",
  "energy",
  "cover_control",
  "cover_position",
  "icon"
];
var LABEL_ENCODINGS = ["utf8-hex4", "utf8", "utf8-raw"];
var TIME_SYNCS = ["1970", "2000", "off"];
var COMPARED_FIELDS = ["id", "code", "type", "access", "min", "max", "scale", "step", "unit", "values"];
var MAX_UNITS = ["bytes", "chars"];
var LABEL_ROLES = ["label", "scene_label"];
var GANG_REQUIRED = ["label", "scene_label", "scene"];
var GANG_ALLOWED = ["switch", ...GANG_REQUIRED];
var ROLE_TYPES = {
  switch: ["bool"],
  backlight: ["bool", "value"],
  power: ["value"],
  current: ["value"],
  voltage: ["value"],
  energy: ["value"],
  cover_control: ["enum"],
  cover_position: ["value"]
};
var COVER_COMMANDS = ["open", "stop", "close"];
var ROLE_PROPERTIES = {
  switch: "state",
  label: "name",
  scene_label: "scene_name",
  scene: "action",
  cover_control: "state",
  cover_position: "position"
};
var SHARED_PROPERTY_ROLES = ["scene", "cover_position"];
var UNSUPPORTED_TYPES = ["raw", "bitmap"];
var RESERVED_PROPERTIES = [
  "scene_store",
  "scene_recall",
  "scene_add",
  "scene_remove",
  "scene_remove_all",
  "scene_rename",
  "read",
  "write",
  "command",
  "reset",
  "zclcommand"
];
var PLACEHOLDER_MANUFACTURER = "_TZE200_placeholder";
var FICTIONAL_PREFIX = "_TZE200_maxsenex";
var SpecError = class extends Error {
  /**
   * @param {string[]} problems every problem found, each a plain sentence
   * @param {string} [subject] what has the problems
   */
  constructor(problems, subject = "The spec") {
    const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
    super(`${subject} has ${count}:
${problems.map((problem) => `- ${problem}`).join("\n")}`);
    this.name = "SpecError";
    this.problems = problems;
  }
};
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isText = (value) => typeof value === "string" && value.trim() !== "";
var hasSpace = (text) => /\s/.test(text);
var spaceProblem = (what, text) => `The ${what} "${text}" has a space in it. Write it exactly as Zigbee2MQTT shows it.`;
var isCount = (value) => Number.isInteger(value) && value >= 1;
function modelNameProblem(model) {
  if (typeof model === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model)) return null;
  return `The model name '${model ?? ""}' is not usable. Use letters, digits, '-', '_' and '.', with no spaces.`;
}
function propertyName({ role, type, property, code }) {
  if (role === "icon") return null;
  if (role !== void 0) return ROLE_PROPERTIES[role] ?? role;
  return UNSUPPORTED_TYPES.includes(type) ? null : property ?? code;
}
function propertyOf(dp) {
  const name = propertyName(dp);
  return name === null || dp.gang === void 0 || dp.role === "scene" ? name : `${name}_l${dp.gang}`;
}
function differenceProblems(differences) {
  if (differences === void 0) return [];
  if (!isObject(differences) || Object.keys(differences).length === 0) {
    return ['has a "differsFromExport" that is not {"<field>": "<reason>"}. Correct it, or remove it.'];
  }
  return Object.entries(differences).flatMap(([field, reason]) => {
    if (!COMPARED_FIELDS.includes(field)) {
      return [`has "differsFromExport" for '${field}'; use one of ${COMPARED_FIELDS.join(", ")}.`];
    }
    return isText(reason) ? [] : [`has "differsFromExport" without a reason for ${field}. Say in a sentence why it differs.`];
  });
}
function datapointProblems(datapoints) {
  if (!Array.isArray(datapoints) || datapoints.length === 0) {
    return ["There are no datapoints. List at least one."];
  }
  const problems = [];
  const ids = /* @__PURE__ */ new Set();
  const codes = /* @__PURE__ */ new Map();
  const roles = /* @__PURE__ */ new Map();
  const properties = /* @__PURE__ */ new Map();
  datapoints.forEach((dp, index) => {
    if (!isObject(dp)) {
      problems.push(`The datapoint at position ${index + 1} is not an object.`);
      return;
    }
    const hasId = Number.isInteger(dp.id) && dp.id >= 1 && dp.id <= 255;
    const label2 = hasId ? `DP ${dp.id}` : `The datapoint at position ${index + 1} (${dp.code ?? "no code"})`;
    const say = (text) => problems.push(`${label2} ${text}`);
    if (dp.id === void 0 || dp.id === "") say("has no id. Add the DP number.");
    else if (!hasId) say(`has id '${dp.id}'; use a whole number from 1 to 255.`);
    else if (ids.has(dp.id)) problems.push(`DP id ${dp.id} is used twice. Each DP needs its own id.`);
    ids.add(dp.id);
    if (!isText(dp.code)) say("has no code. Add one.");
    else if (codes.has(dp.code)) {
      problems.push(`The code '${dp.code}' is used twice, by ${codes.get(dp.code)} and ${label2}. Give each DP its own code.`);
    } else codes.set(dp.code, label2);
    if (!isText(dp.name)) say("has no name. Add one.");
    if (!TYPES.includes(dp.type)) say(`has type '${dp.type ?? ""}'; use one of ${TYPES.join(", ")}.`);
    if (!ACCESS.includes(dp.access)) say(`has access '${dp.access ?? ""}'; use one of ${ACCESS.join(", ")}.`);
    if (dp.type === "value") {
      for (const limit of ["min", "max"]) {
        if (!Number.isFinite(dp[limit])) say(`is a value and needs ${limit}, a number.`);
      }
      if (dp.min > dp.max) say("has a min above its max. Swap or correct them.");
      if (!Number.isInteger(dp.scale) || dp.scale < 0) {
        say("is a value and needs scale, the number of decimal places (0 or more).");
      }
      if (dp.step !== void 0 && !isCount(dp.step)) say(`has step '${dp.step}'; use a whole number from 1, or remove it.`);
      if (typeof dp.unit !== "string") say("is a value and needs unit, which may be empty ('').");
    }
    if (dp.type === "enum") {
      const { values } = dp;
      if (!Array.isArray(values) || values.length === 0 || !values.every(isText) || new Set(values).size !== values.length) {
        say("is an enum and needs values, a list of different names in Tuya number order.");
      }
    }
    differenceProblems(dp.differsFromExport).forEach(say);
    const hasRole = dp.role !== void 0;
    if (hasRole && !ROLES.includes(dp.role)) say(`has role '${dp.role}'; use one of ${ROLES.join(", ")}, or none.`);
    if (dp.gang !== void 0 && !isCount(dp.gang)) say(`has gang '${dp.gang}'; use a whole number from 1.`);
    if (dp.property !== void 0 && !isText(dp.property)) say("has an empty property. Name it or remove it.");
    if (GANG_REQUIRED.includes(dp.role) && dp.gang === void 0) say(`has role ${dp.role} and needs a gang (1 or more).`);
    if (ROLES.includes(dp.role) && !GANG_ALLOWED.includes(dp.role) && dp.gang !== void 0) {
      say(`has role ${dp.role}, which takes no gang. Remove the gang.`);
    }
    if (TYPES.includes(dp.type) && Object.hasOwn(ROLE_TYPES, dp.role) && !ROLE_TYPES[dp.role].includes(dp.type)) {
      say(`has role ${dp.role}, which needs a DP of type ${ROLE_TYPES[dp.role].join(" or ")}, not ${dp.type}.`);
    } else if (dp.role === "cover_control" && Array.isArray(dp.values) && !COVER_COMMANDS.every((command) => dp.values.includes(command))) {
      say("has role cover_control and needs the values open, stop and close. Name them so, in the DP's own order.");
    }
    if (LABEL_ROLES.includes(dp.role)) {
      if (!LABEL_ENCODINGS.includes(dp.encoding)) {
        say(`is a label and needs encoding, one of ${LABEL_ENCODINGS.join(", ")}.`);
      } else {
        const type = dp.encoding === "utf8-raw" ? "raw" : "string";
        if (dp.type !== type) say(`uses the ${dp.encoding} encoding, which needs a DP of type ${type}.`);
      }
      if (!isCount(dp.maxLength)) say("needs maxLength, a whole number from 1: the longest label the screen takes.");
      if (!MAX_UNITS.includes(dp.maxUnit)) say(`needs maxUnit, one of ${MAX_UNITS.join(", ")}.`);
    }
    let roleTaken = false;
    if (ROLES.includes(dp.role) && dp.role !== "icon") {
      const side = dp.role === "cover_position" && dp.access === "ro" ? "reports" : "takes";
      const key = `${dp.role} ${dp.gang ?? ""} ${side}`;
      roleTaken = roles.has(key);
      if (roleTaken) {
        const gang = dp.gang === void 0 ? "" : ` for gang ${dp.gang}`;
        problems.push(`The role ${dp.role} is used by ${roles.get(key)} and ${label2}${gang}. Only one DP can have it.`);
      } else roles.set(key, label2);
    }
    if (!hasRole && dp.gang !== void 0 && dp.property === void 0) {
      say('has a gang and no role, so it needs a property, for example "mode".');
      return;
    }
    if (roleTaken || (hasRole ? !ROLES.includes(dp.role) : !isText(dp.property ?? dp.code))) return;
    const property = propertyOf(dp);
    if (property === null) return;
    const name = propertyName(dp);
    if (RESERVED_PROPERTIES.includes(name)) {
      say(
        `would be the property '${name}', which Zigbee2MQTT keeps for itself. Give it another "property", or another code where the export has no property.`
      );
    }
    const owner = properties.get(property);
    if (!owner) properties.set(property, { label: label2, role: dp.role });
    else if (owner.role !== dp.role || !SHARED_PROPERTY_ROLES.includes(dp.role)) {
      problems.push(`${owner.label} and ${label2} would both be the property '${property}'. Give one another role or property.`);
    }
  });
  return problems;
}
function validateSpec(spec) {
  if (!isObject(spec)) throw new SpecError(["A spec is a JSON object."]);
  const problems = [];
  if (spec.schema !== 1) problems.push('Set "schema" to 1.');
  const modelProblem = modelNameProblem(spec.model);
  if (modelProblem) problems.push(modelProblem);
  if (!isText(spec.name)) problems.push(`Set "name" to the device's name.`);
  if (typeof spec.fictional !== "boolean") problems.push('Set "fictional" to true or false.');
  if (spec.tuyaProductId !== null && !isText(spec.tuyaProductId)) {
    problems.push('Set "tuyaProductId" to the Tuya product id, or null.');
  }
  if (!isText(spec.zigbeeModel)) problems.push('Set "zigbeeModel", for example "TS0601".');
  else if (hasSpace(spec.zigbeeModel)) problems.push(spaceProblem("Zigbee model", spec.zigbeeModel));
  if (typeof spec.fingerprintPlaceholder !== "boolean") {
    problems.push('Set "fingerprintPlaceholder" to true or false.');
  }
  const names = spec.manufacturerNames;
  if (!Array.isArray(names) || names.length === 0 || !names.every(isText)) {
    problems.push('Set "manufacturerNames" to a list with at least one name.');
  } else {
    problems.push(...names.filter(hasSpace).map((name) => spaceProblem("manufacturer name", name)));
    if (names.includes(PLACEHOLDER_MANUFACTURER) && spec.fingerprintPlaceholder !== true) {
      problems.push(`${PLACEHOLDER_MANUFACTURER} is not a real name. Set "fingerprintPlaceholder" to true.`);
    }
    const mustLookFictional = spec.fictional === true && spec.reuse === void 0;
    if (mustLookFictional && !names.every((name) => name.startsWith(FICTIONAL_PREFIX))) {
      problems.push(`This spec is fictional, so every manufacturer name must start with ${FICTIONAL_PREFIX}.`);
    }
  }
  if (spec.timeSync !== void 0 && !TIME_SYNCS.includes(spec.timeSync)) {
    problems.push('Set "timeSync" to "1970", "2000" or "off", or remove it.');
  }
  const { openQuestions = [] } = spec;
  if (!Array.isArray(openQuestions) || !openQuestions.every(isText)) {
    problems.push('Set "openQuestions" to a list of questions, or remove it.');
  }
  const { reuse } = spec;
  if (reuse !== void 0 && !(isObject(reuse) && isText(reuse.vendor) && isText(reuse.model))) {
    problems.push('Set "reuse" to {"vendor": \u2026, "model": \u2026}, the names npm run check-upstream gives, or remove it.');
  }
  if (reuse === void 0 || spec.datapoints !== void 0) problems.push(...datapointProblems(spec.datapoints));
  if (problems.length) {
    throw new SpecError(problems, modelProblem ? "The spec" : `The spec for ${spec.model}`);
  }
  return spec;
}

// src/lib/roles.mjs
var { access: ea, presets: e } = exposes;
var { onOff, coverPosition, static: always } = tuya.valueConverter;
var { divideBy, lookup } = tuya.valueConverterBasic;
var ACCESS2 = { ro: ea.STATE, rw: ea.STATE_SET, wo: ea.SET };
var canSet = ({ access }) => access !== "ro";
var canReport = ({ access }) => access !== "wo";
var UNITS = { "kW\xB7h": "kWh", "\u2103": "\xB0C" };
var scaled = ({ scale }, number) => number / 10 ** scale;
var withUnit = (expose, { unit }) => unit ? expose.withUnit(UNITS[unit] ?? unit) : expose;
var UNLISTED = /* @__PURE__ */ Symbol("unlisted");
var enumLookup = (names) => lookup(Object.fromEntries(names.map((name, index) => [name, tuya.enum(index)])), UNLISTED);
var plainText = (dp) => ({
  to: (value) => {
    const text = asText(value, `'${propertyOf(dp)}' (DP ${dp.id})`);
    if (/[^\0-\xff]/.test(text)) {
      throw new Error(`"${text}" has a character DP ${dp.id} (${dp.code}) cannot carry. Use plain Latin letters.`);
    }
    return text;
  },
  from: (value) => value
});
function assertAllowed(dp, value) {
  const raw = value * 10 ** dp.scale;
  const noise = 1e-6;
  const subject = `'${propertyOf(dp)}' (DP ${dp.id})`;
  if (!(Number.isFinite(value) && raw >= dp.min - noise && raw <= dp.max + noise)) {
    throw new Error(
      `${subject} takes a number from ${scaled(dp, dp.min)} to ${scaled(dp, dp.max)}, not ${shown(value)}.`
    );
  }
  if (dp.step === void 0) return;
  const offset = raw - dp.min;
  if (Math.abs(offset - Math.round(offset / dp.step) * dp.step) <= noise) return;
  throw new Error(
    `${subject} goes in steps of ${scaled(dp, dp.step)} from ${scaled(dp, dp.min)}, so it cannot be ${shown(value)}.`
  );
}
function numberConverter(dp) {
  const { to, from } = divideBy(10 ** dp.scale);
  return {
    to: (value) => {
      assertAllowed(dp, value);
      return to(value);
    },
    from
  };
}
function byType(dp, name) {
  const access = ACCESS2[dp.access];
  switch (dp.type) {
    case "bool":
      return { expose: e.binary(name, access, "ON", "OFF"), converter: onOff };
    case "value": {
      const expose = e.numeric(name, access).withValueMin(scaled(dp, dp.min)).withValueMax(scaled(dp, dp.max)).withValueStep(scaled(dp, dp.step ?? 1));
      return { expose: withUnit(expose, dp), converter: numberConverter(dp) };
    }
    case "enum":
      return { expose: e.enum(name, access, dp.values), converter: enumLookup(dp.values) };
    case "string":
      return { expose: e.text(name, access), converter: plainText(dp) };
    default:
      return null;
  }
}
function setFeatureAccess(expose, name, access) {
  if (expose.features.find((feature) => feature.name === name).access !== access) expose.setAccess(name, access);
  return expose;
}
function switchExpose({ access }) {
  return setFeatureAccess(tuya.exposes.switch(), "state", ACCESS2[access]);
}
var measurement = (dp) => ({
  expose: withUnit(e[dp.role]().withAccess(ACCESS2[dp.access]), dp),
  converter: numberConverter(dp)
});
var label = (name) => (dp) => ({
  expose: e.text(name, ACCESS2[dp.access]).withDescription(dp.name),
  converter: labelConverter(dp)
});
var ROLE_PARTS = {
  switch: (dp) => ({ expose: switchExpose(dp), converter: onOff }),
  label: label("name"),
  scene_label: label("scene_name"),
  backlight: (dp) => byType(dp, "backlight"),
  power: measurement,
  current: measurement,
  voltage: measurement,
  energy: measurement
};
function coverExposes(datapoints) {
  const control = datapoints.find(({ role }) => role === "cover_control");
  const positions = datapoints.filter(({ role }) => role === "cover_position");
  if (!control && positions.length === 0) return [];
  const expose = e.cover_position();
  const stateReports = positions.length > 0 || canReport(control);
  setFeatureAccess(expose, "state", (stateReports ? ea.STATE : 0) | (control && canSet(control) ? ea.SET : 0));
  if (positions.length === 0) return [expose.removeFeature("position")];
  return [setFeatureAccess(expose, "position", positions.some(canSet) ? ea.STATE_SET : ea.STATE)];
}
function positionConverter(dp) {
  const divide = divideBy(10 ** dp.scale);
  return {
    to: (value, meta) => {
      assertAllowed(dp, value);
      return divide.to(coverPosition.to(value, meta));
    },
    from: (value, ...context) => coverPosition.from(divide.from(value), ...context)
  };
}
function row(dp, { to, from }, { reports = canReport(dp) } = {}) {
  return [dp.id, propertyOf(dp), { ...to && canSet(dp) && { to }, ...from && reports && { from } }];
}
function enumRows(dp, { to, from }) {
  const property = propertyOf(dp);
  const read = (...args) => {
    const value = from(...args);
    return value === UNLISTED ? {} : { [property]: value };
  };
  return [...canReport(dp) ? [[dp.id, null, { from: read }]] : [], ...canSet(dp) ? [[dp.id, property, { to }]] : []];
}
function describeDatapoints(datapoints) {
  const found = coverExposes(datapoints);
  const rows = [];
  const scenes = [];
  for (const dp of datapoints) {
    if (dp.role === "icon") continue;
    if (dp.role === "scene") {
      const action = `scene_${dp.gang}`;
      scenes.push(action);
      rows.push(row(dp, always(action), { reports: true }));
    } else if (dp.role === "cover_control") {
      rows.push(...enumRows(dp, enumLookup(dp.values.map((value) => value.toUpperCase()))));
    } else if (dp.role === "cover_position") {
      const position = row(dp, positionConverter(dp), { reports: true });
      if (canSet(dp)) rows.unshift(position);
      else rows.push(position);
    } else {
      const part = dp.role ? ROLE_PARTS[dp.role](dp) : byType(dp, propertyName(dp));
      if (!part) continue;
      const { expose, converter } = part;
      if (!dp.role) expose.withDescription(dp.name);
      found.push(dp.gang ? expose.withEndpoint(`l${dp.gang}`) : expose);
      rows.push(...dp.type === "enum" ? enumRows(dp, converter) : [row(dp, converter)]);
    }
  }
  if (scenes.length) found.push(e.action(scenes));
  return { exposes: found, rows };
}

// src/lib/define.mjs
function gangEndpoints(datapoints) {
  const gangs = [...new Set(datapoints.map(({ gang }) => gang).filter(Boolean))].sort((a, b) => a - b);
  return Object.fromEntries(gangs.map((gang) => [`l${gang}`, 1]));
}
function defineTuyaDevice(spec, options = {}) {
  validateSpec(spec);
  if (spec.reuse) {
    throw new Error(
      `${spec.model} has "reuse" in its spec. Use brandedReuse from src/lib/reuse.mjs in src/devices/${spec.model}.mjs.`
    );
  }
  const { exposes: exposes3, rows } = describeDatapoints(spec.datapoints);
  const endpoints = gangEndpoints(spec.datapoints);
  return {
    fingerprint: tuya2.fingerprint(spec.zigbeeModel, spec.manufacturerNames),
    model: spec.model,
    vendor: "Maxsen",
    description: options.description ?? spec.name,
    extend: [
      tuya2.modernExtend.tuyaBase({ dp: true, timeStart: spec.timeSync ?? "off" }),
      ...Object.keys(endpoints).length ? [m.deviceEndpoints({ endpoints })] : [],
      ...options.extend ?? []
    ],
    exposes: [...exposes3, ...options.exposes ?? []],
    meta: { tuyaDatapoints: [...rows, ...options.datapoints ?? []] }
  };
}

// src/devices/example-sw4-lcd.mjs
var example_sw4_lcd_default2 = defineTuyaDevice(example_sw4_lcd_default, { description: "4-gang screen switch with scene buttons (fictional example)" });
export {
  example_sw4_lcd_default2 as default
};
