// Republishes a device that zigbee-herdsman-converters already supports under another brand as a
// Maxsen device. Everything here also runs inside Zigbee2MQTT, from the one file the build makes.
import {fingerprint} from 'zigbee-herdsman-converters/lib/tuya';
import {validateSpec} from './spec.mjs';

/** The least a device needs for the library to look up its definition and list its exposes. */
export function standInDevice(modelID, manufacturerName) {
  return {modelID, manufacturerName, ieeeAddr: '0x0000000000000000', endpoints: [], getEndpoint: () => undefined};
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

/** Whether a library definition is for devices with this Zigbee model. */
export function isForZigbeeModel(definition, zigbeeModel) {
  const models = [...(definition.zigbeeModel ?? []), ...(definition.fingerprint ?? []).map(({modelID}) => modelID)];
  return models.some((each) => each?.toLowerCase() === zigbeeModel.toLowerCase());
}

/** Whether a fingerprint allows this Zigbee model and manufacturer name, whatever else it asks for. */
export function allowsNames(print, {zigbeeModel, manufacturerName}) {
  return [[print.modelID, zigbeeModel], [print.manufacturerName, manufacturerName]].every(
    ([wanted, actual]) => wanted === undefined || wanted === actual,
  );
}

/** Whether a definition carries the vendor and model of `reuse`, as itself or as a white label of the device. */
function isSoldAs(definition, {zigbeeModel, manufacturerNames, reuse}) {
  if (definition.vendor === reuse.vendor && definition.model === reuse.model) return true;
  return (definition.whiteLabel ?? []).some(
    (label) =>
      (label.vendor ?? definition.vendor) === reuse.vendor && label.model === reuse.model &&
      label.fingerprint?.some((print) =>
        manufacturerNames.some((manufacturerName) => allowsNames(print, {zigbeeModel, manufacturerName}))),
  );
}

/**
 * The library's own definition that "reuse" names, as its device file has it. Never change it.
 * It is read from the device files and not looked up by fingerprint: a lookup depends on the firmware of a
 * device that is not here, and it finds external converters first, so also an earlier version of this one.
 */
async function upstreamDefinition(spec) {
  const fits = (definition) => isForZigbeeModel(definition, spec.zigbeeModel) && isSoldAs(definition, spec);
  const {default: tuya} = await import('zigbee-herdsman-converters/devices/tuya');
  const found = tuya.definitions.find(fits);
  if (found) return found;
  // Loading every device file takes time and memory, so it is done only for a device outside Tuya's.
  const {default: all} = await import('zigbee-herdsman-converters/devices/index');
  return all.default.find(fits);
}

/**
 * @param {object} spec a datapoints/<model>.json with "reuse"
 * @param {{description?: string, extend?: object[], exposes?: object[], datapoints?: Array[]}} [options]
 *   what to add to the upstream definition. The description is the spec's name unless given here.
 *   Datapoints need an upstream definition, or an extend, that reads Tuya datapoints.
 * @returns {Promise<object>} the upstream definition that "reuse" names, with a Maxsen identity
 * @throws {Error} when the spec is unusable, or the library has no device that "reuse" names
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

  const found = await upstreamDefinition(spec);
  if (!found) {
    throw new Error(
      `${model} cannot reuse ${reuse.vendor} ${reuse.model}: this version of zigbee-herdsman-converters has no such ` +
        `device for ${zigbeeModel} ${manufacturerNames.join(', ')}. Correct "reuse" in datapoints/${model}.json with ` +
        `npm run check-upstream -- --model ${model}`,
    );
  }

  // Its other fingerprints and brands stay with upstream; a white label would also replace the Maxsen name.
  const {fingerprint: _, zigbeeModel: __, whiteLabel: ___, ...upstream} = found;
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
