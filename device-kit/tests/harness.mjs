// Loads a converter file and drives its definition the way Zigbee2MQTT 2.14.4 does
// (externalJS.js, externalConverters.js, publish.js and receive.js in its dist/extension).
import {copyFile, mkdtemp, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import * as zhc from 'zigbee-herdsman-converters';
import {dataTypes} from 'zigbee-herdsman-converters/lib/tuya';

const NODE_MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));

// ZHC logs every lookup to the console by default; keep only what a developer should act on.
const ignore = () => {};
const logger = {
  debug: ignore,
  info: ignore,
  warning: (message) => console.warn(message),
  error: (message) => console.error(message),
};
zhc.setLogger(logger);

const DATATYPE_IDS = {
  raw: dataTypes.raw,
  bool: dataTypes.bool,
  value: dataTypes.number,
  string: dataTypes.string,
  enum: dataTypes.enum,
  bitmap: dataTypes.bitmap,
};
const DATATYPE_NAMES = Object.fromEntries(Object.entries(DATATYPE_IDS).map(([name, id]) => [id, name]));

export async function loadConverter(file) {
  const folder = await mkdtemp(join(tmpdir(), 'maxsen-converter-'));
  try {
    // Windows needs a junction to link a folder without administrator rights.
    await symlink(NODE_MODULES, join(folder, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const copy = join(folder, basename(file));
    await copyFile(file, copy);
    const {default: exported} = await import(pathToFileURL(copy).href);
    if (!exported) {
      throw new Error(`${basename(file)} has no default export. Export one definition or an array of definitions.`);
    }
    return Array.isArray(exported) ? exported : [exported];
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
}

let registrations = 0;

export async function withDefinitions(defs, fn) {
  registrations += 1;
  const name = `harness-${registrations}.mjs`;
  try {
    for (const definition of defs) {
      // ZHC validates a definition only when it carries this name, and removes it by this name.
      definition.externalConverterName = name;
      zhc.addExternalDefinition(definition);
    }
    return await fn(zhc);
  } finally {
    zhc.removeExternalDefinitions(name);
  }
}

// ZHC recognises devices and endpoints by these two class names, so they must not be renamed.
class Endpoint {
  ID = 1;
  inputClusters = [];
  outputClusters = [];
  calls = [];
  #device;

  constructor(device) {
    this.#device = device;
    this.deviceIeeeAddress = device.ieeeAddr;
  }

  getDevice() {
    return this.#device;
  }

  async command(cluster, command, payload, options) {
    this.calls.push({method: 'command', cluster, command, payload, options});
    return {};
  }

  async write(cluster, attributes, options) {
    this.calls.push({method: 'write', cluster, attributes, options});
  }

  async read(cluster, attributes, options) {
    this.calls.push({method: 'read', cluster, attributes, options});
    return {};
  }
}

let devices = 0;

class Device {
  type = 'Router';

  constructor({modelID, manufacturerName}) {
    // ZHC keeps per-device state under the address, so every mock needs its own.
    devices += 1;
    this.ieeeAddr = `0x${devices.toString(16).padStart(16, '0')}`;
    this.modelID = modelID;
    this.manufacturerName = manufacturerName;
    this.endpoints = [new Endpoint(this)];
  }

  getEndpoint(id) {
    return this.endpoints.find((endpoint) => endpoint.ID === id);
  }
}

export function mockDevice({modelID, manufacturerName}) {
  return new Device({modelID, manufacturerName});
}

export async function resolve(device) {
  const definition = await zhc.findByDevice(device);
  if (!definition) {
    throw new Error(
      `No definition matches ${device.modelID} / ${device.manufacturerName}. Check the fingerprint in the converter.`,
    );
  }
  return definition;
}

/** Splits `state_l1` into its key and endpoint, for the endpoint names the definition declares. */
function splitKey(property, endpoints) {
  const name = Object.keys(endpoints).find((n) => n !== 'default' && property.endsWith(`_${n}`));
  return name ? {key: property.slice(0, -name.length - 1), endpointName: name} : {key: property};
}

/** The message as Zigbee2MQTT hands it to a converter: this endpoint's suffix removed from its keys. */
function messageFor(endpointName, values) {
  if (!endpointName) return {...values};
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key.endsWith(endpointName) ? key.slice(0, -endpointName.length - 1) : key,
      value,
    ]),
  );
}

/** Sends `values` as one Zigbee2MQTT `set` message. A converter's error is thrown, not logged. */
export async function set(definition, device, values) {
  const endpoints = definition.endpoint?.(device) ?? {};
  const alreadySent = new Map(device.endpoints.map((endpoint) => [endpoint, endpoint.calls.length]));
  const used = new Map();

  for (const [property, value] of Object.entries(values)) {
    const {key, endpointName} = splitKey(property, endpoints);
    const target = device.getEndpoint(endpoints[endpointName ?? 'default']) ?? device.endpoints[0];
    const converter = definition.toZigbee.find(
      (c) => (!c.key || c.key.includes(key)) && (!c.endpoints || (endpointName && c.endpoints.includes(endpointName))),
    );
    if (!converter?.convertSet) {
      throw new Error(`${definition.model} has no converter that can set '${property}'.`);
    }
    // A converter handles the whole message at once, so it runs once per endpoint.
    const usedHere = used.get(target) ?? new Set();
    if (usedHere.has(converter)) continue;
    used.set(target, usedHere.add(converter));

    await converter.convertSet(target, key, value, {
      endpoint_name: endpointName,
      options: {},
      message: messageFor(endpointName, values),
      device,
      state: {},
      mapped: definition,
      deviceExposesChanged: ignore,
      publish: ignore,
    });
  }

  return device.endpoints
    .flatMap((endpoint) => endpoint.calls.slice(alreadySent.get(endpoint)))
    .filter((call) => call.method === 'command' && call.cluster === 'manuSpecificTuya' && call.payload.dpValues)
    .flatMap((call) => call.payload.dpValues)
    .map(({dp, datatype, data}) => ({dp, datatype: DATATYPE_NAMES[datatype], data: [...data]}));
}

let sequence = 0;

/** Delivers one Tuya report carrying `dps` and returns the state Zigbee2MQTT would publish. */
export async function report(definition, device, dps) {
  const dpValues = dps.map(({dp, datatype, data}) => {
    if (!(datatype in DATATYPE_IDS)) {
      throw new Error(`DP ${dp} has the unknown datatype '${datatype}'. Use one of: ${Object.keys(DATATYPE_IDS).join(', ')}.`);
    }
    return {dp, datatype: DATATYPE_IDS[datatype], data: Buffer.from(data)};
  });
  // ZHC drops a message whose sequence number it has just seen.
  sequence += 1;
  const message = {
    type: 'commandDataReport',
    cluster: 'manuSpecificTuya',
    data: {seq: sequence, dpValues},
    device,
    endpoint: device.endpoints[0],
    linkquality: 255,
    groupID: 0,
    meta: {zclTransactionSequenceNumber: sequence},
  };
  const meta = {device, logger, state: {}, deviceExposesChanged: ignore};
  const state = {};
  const publish = (payload) => {
    zhc.postProcessConvertedFromZigbeeMessage(definition, payload, {}, device);
    Object.assign(state, payload);
  };

  const converters = definition.fromZigbee.filter(
    (c) => c.cluster === message.cluster && [c.type].flat().includes(message.type),
  );
  const converted = {};
  for (const converter of converters) {
    Object.assign(converted, await converter.convert(definition, message, publish, {}, meta));
  }
  publish(converted);
  return state;
}

function int32(n) {
  const bytes = Buffer.alloc(4);
  // Tuya sends negative numbers as two's complement.
  bytes.writeUInt32BE(n >>> 0);
  return [...bytes];
}

/** ZHC sends and reads a string DP as one byte per character, so other characters cannot be framed. */
function oneBytePerCharacter(text) {
  const bytes = Array.from({length: text.length}, (_, i) => text.charCodeAt(i));
  if (bytes.some((byte) => byte > 0xff)) {
    throw new Error(`'${text}' has a character that does not fit in one byte. Encode the text before framing it.`);
  }
  return bytes;
}

export const frame = {
  bool: (dp, on) => ({dp, datatype: 'bool', data: [on ? 1 : 0]}),
  value: (dp, n) => ({dp, datatype: 'value', data: int32(n)}),
  enum: (dp, n) => ({dp, datatype: 'enum', data: [n]}),
  string: (dp, text) => ({dp, datatype: 'string', data: oneBytePerCharacter(text)}),
  raw: (dp, bytes) => ({dp, datatype: 'raw', data: [...bytes]}),
};
