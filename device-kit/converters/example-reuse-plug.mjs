// Maxsen example-reuse-plug — built from datapoints/example-reuse-plug.json. Do not edit; run npm run build.

// datapoints/example-reuse-plug.json
var example_reuse_plug_default = {
  schema: 1,
  model: "example-reuse-plug",
  name: "Example rebranded metering plug",
  fictional: true,
  tuyaProductId: null,
  zigbeeModel: "TS011F",
  manufacturerNames: [
    "_TZ3008_xvfd3nkp"
  ],
  fingerprintPlaceholder: false,
  reuse: {
    vendor: "EIGHTREE",
    model: "EIGHTREE Socket"
  }
};

// src/lib/reuse.mjs
import { fingerprint } from "zigbee-herdsman-converters/lib/tuya";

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
    const label = hasId ? `DP ${dp.id}` : `The datapoint at position ${index + 1} (${dp.code ?? "no code"})`;
    const say = (text) => problems.push(`${label} ${text}`);
    if (dp.id === void 0 || dp.id === "") say("has no id. Add the DP number.");
    else if (!hasId) say(`has id '${dp.id}'; use a whole number from 1 to 255.`);
    else if (ids.has(dp.id)) problems.push(`DP id ${dp.id} is used twice. Each DP needs its own id.`);
    ids.add(dp.id);
    if (!isText(dp.code)) say("has no code. Add one.");
    else if (codes.has(dp.code)) {
      problems.push(`The code '${dp.code}' is used twice, by ${codes.get(dp.code)} and ${label}. Give each DP its own code.`);
    } else codes.set(dp.code, label);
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
        problems.push(`The role ${dp.role} is used by ${roles.get(key)} and ${label}${gang}. Only one DP can have it.`);
      } else roles.set(key, label);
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
    if (!owner) properties.set(property, { label, role: dp.role });
    else if (owner.role !== dp.role || !SHARED_PROPERTY_ROLES.includes(dp.role)) {
      problems.push(`${owner.label} and ${label} would both be the property '${property}'. Give one another role or property.`);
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

// src/lib/reuse.mjs
function isForZigbeeModel(definition, zigbeeModel) {
  const models = [...definition.zigbeeModel ?? [], ...(definition.fingerprint ?? []).map(({ modelID }) => modelID)];
  return models.some((each) => each?.toLowerCase() === zigbeeModel.toLowerCase());
}
function allowsNames(print, { zigbeeModel, manufacturerName }) {
  return [[print.modelID, zigbeeModel], [print.manufacturerName, manufacturerName]].every(
    ([wanted, actual]) => wanted === void 0 || wanted === actual
  );
}
function isSoldAs(definition, { zigbeeModel, manufacturerNames, reuse }) {
  if (definition.vendor === reuse.vendor && definition.model === reuse.model) return true;
  return (definition.whiteLabel ?? []).some(
    (label) => (label.vendor ?? definition.vendor) === reuse.vendor && label.model === reuse.model && label.fingerprint?.some((print) => manufacturerNames.some((manufacturerName) => allowsNames(print, { zigbeeModel, manufacturerName })))
  );
}
async function upstreamDefinition(spec) {
  const fits = (definition) => isForZigbeeModel(definition, spec.zigbeeModel) && isSoldAs(definition, spec);
  const { default: tuya } = await import("zigbee-herdsman-converters/devices/tuya");
  const found = tuya.definitions.find(fits);
  if (found) return found;
  const { default: all } = await import("zigbee-herdsman-converters/devices/index");
  return all.default.find(fits);
}
async function brandedReuse(spec, options = {}) {
  validateSpec(spec);
  const { model, zigbeeModel, manufacturerNames, reuse } = spec;
  if (!reuse) {
    throw new Error(`${model} has no "reuse" in its spec. Add it, or use defineTuyaDevice from src/lib/define.mjs.`);
  }
  if (spec.fingerprintPlaceholder) {
    throw new Error(`${model} has a placeholder fingerprint, which finds no upstream device. Put the real one into the spec.`);
  }
  const found = await upstreamDefinition(spec);
  if (!found) {
    throw new Error(
      `${model} cannot reuse ${reuse.vendor} ${reuse.model}: this version of zigbee-herdsman-converters has no such device for ${zigbeeModel} ${manufacturerNames.join(", ")}. Correct "reuse" in datapoints/${model}.json with npm run check-upstream -- --model ${model}`
    );
  }
  const { fingerprint: _, zigbeeModel: __, whiteLabel: ___, ...upstream } = found;
  const { extend = [], exposes = [], datapoints = [] } = options;
  const added = [...extend, ...exposes.length ? [{ isModernExtend: true, exposes }] : []];
  return {
    ...upstream,
    fingerprint: fingerprint(zigbeeModel, manufacturerNames),
    model,
    vendor: "Maxsen",
    description: options.description ?? spec.name,
    ...added.length && { extend: [...upstream.extend ?? [], ...added] },
    ...datapoints.length && {
      meta: { ...upstream.meta, tuyaDatapoints: [...upstream.meta?.tuyaDatapoints ?? [], ...datapoints] }
    }
  };
}

// src/devices/example-reuse-plug.mjs
var example_reuse_plug_default2 = await brandedReuse(example_reuse_plug_default, { description: "Rebranded metering smart plug (fictional example)" });
export {
  example_reuse_plug_default2 as default
};
