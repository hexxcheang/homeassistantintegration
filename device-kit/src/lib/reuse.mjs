// Republishes a device that zigbee-herdsman-converters already supports under another brand as a
// Maxsen device. Everything here also runs inside Zigbee2MQTT, from the one file the build makes.
import * as zhc from 'zigbee-herdsman-converters';
import {fingerprint} from 'zigbee-herdsman-converters/lib/tuya';
import {validateSpec} from './spec.mjs';

/** The kinds of device to look up as: some upstream fingerprints also ask for the kind. */
export const DEVICE_TYPES = ['Router', 'EndDevice'];

/** The least a device needs for the library to look up its definition and list its exposes. */
export function standInDevice(modelID, manufacturerName, type = DEVICE_TYPES[0]) {
  return {modelID, manufacturerName, type, ieeeAddr: '0x0000000000000000', endpoints: [], getEndpoint: () => undefined};
}

/** A prepared definition's exposes; some definitions choose them for each device. */
export function exposesOf(definition, device) {
  return typeof definition.exposes === 'function' ? definition.exposes(device, {}) : definition.exposes;
}

/** Every property a prepared definition exposes for a device, once each. */
export function exposedProperties(definition, device) {
  const properties = exposesOf(definition, device).flatMap((expose) =>
    expose.property ? [expose.property] : (expose.features ?? []).map((feature) => feature.property),
  );
  return [...new Set(properties)];
}

/** Whether a definition carries this vendor and model for the device, as itself or as a white label. */
function isSoldAs(definition, {vendor, model}, device) {
  const matches = (print) =>
    ['modelID', 'manufacturerName'].every((key) => print[key] === undefined || print[key] === device[key]);
  if (definition.vendor === vendor && definition.model === model) return true;
  return (definition.whiteLabel ?? []).some(
    (label) =>
      (label.vendor ?? definition.vendor) === vendor && label.model === model &&
      label.fingerprint?.some(matches),
  );
}

/** The library's own definition for a fingerprint, as its device file has it. Never change it. */
async function upstreamDefinition(zigbeeModel, manufacturerName, reuse) {
  let found;
  for (const type of DEVICE_TYPES) found ??= await zhc.findDefinition(standInDevice(zigbeeModel, manufacturerName, type));
  if (!zhc.externalDefinitions.includes(found)) return found;
  // An external converter answers first. When a converter is saved again, that is its own earlier version,
  // which must not be wrapped once more. Loading every device file is slow, so it is done only here.
  const {default: devices} = await import('zigbee-herdsman-converters/devices/index');
  return devices.default.find((definition) => isSoldAs(definition, reuse, standInDevice(zigbeeModel, manufacturerName)));
}

/**
 * @param {object} spec a datapoints/<model>.json with "reuse"
 * @param {{description?: string, extend?: object[], exposes?: object[], datapoints?: Array[]}} [options]
 *   what to add to the upstream definition. The description is the spec's name unless given here.
 *   Datapoints need an upstream definition, or an extend, that reads Tuya datapoints.
 * @returns {Promise<object>} the upstream definition with a Maxsen identity
 * @throws {Error} when the spec is unusable, or its fingerprint does not lead to one upstream definition
 */
export async function brandedReuse(spec, options = {}) {
  validateSpec(spec);
  const {model, zigbeeModel, manufacturerNames, reuse} = spec;
  if (!reuse) {
    throw new Error(`${model} has no "reuse" in its spec. Add it, or use defineTuyaDevice from src/lib/define.mjs.`);
  }
  if (spec.fingerprintPlaceholder) {
    throw new Error(`${model} has a placeholder fingerprint, which finds no upstream device. Put the real one into the spec.`);
  }

  const found = [];
  for (const name of manufacturerNames) {
    const definition = await upstreamDefinition(zigbeeModel, name, reuse);
    if (!definition) {
      throw new Error(
        `${model} cannot reuse ${reuse.vendor} ${reuse.model}: ${zigbeeModel} ${name} is not in this version of ` +
          'zigbee-herdsman-converters. Check the fingerprint in the spec.',
      );
    }
    found.push(definition);
  }
  if (new Set(found).size > 1) {
    throw new Error(`The manufacturer names of ${model} lead to different upstream devices. Give each its own model.`);
  }

  // Its other fingerprints and brands stay with upstream; a white label would also replace the Maxsen name.
  const {fingerprint: _, zigbeeModel: __, whiteLabel: ___, ...upstream} = found[0];
  const {extend = [], exposes = [], datapoints = []} = options;
  const added = [...extend, ...(exposes.length ? [{isModernExtend: true, exposes}] : [])];
  return {
    ...upstream,
    fingerprint: fingerprint(zigbeeModel, manufacturerNames),
    model,
    vendor: 'Maxsen',
    description: options.description ?? spec.name,
    ...(added.length && {extend: [...(upstream.extend ?? []), ...added]}),
    ...(datapoints.length && {
      meta: {...upstream.meta, tuyaDatapoints: [...(upstream.meta?.tuyaDatapoints ?? []), ...datapoints]},
    }),
  };
}
