// Turns a spec into the zigbee-herdsman-converters definition that a device file exports.
import * as m from 'zigbee-herdsman-converters/lib/modernExtend';
import * as tuya from 'zigbee-herdsman-converters/lib/tuya';
import {describeDatapoints} from './roles.mjs';
import {SpecError, validateSpec} from './spec.mjs';

/** The endpoint names for the gangs in use. Every gang of an all-DP device lives on endpoint 1. */
function gangEndpoints(datapoints) {
  const gangs = [...new Set(datapoints.map(({gang}) => gang).filter(Boolean))].sort((a, b) => a - b);
  return Object.fromEntries(gangs.map((gang) => [`l${gang}`, 1]));
}

/**
 * @param {object} spec a datapoints/<model>.json
 * @param {{description?: string, extend?: object[], exposes?: object[], datapoints?: Array[]}} [options]
 *   what the spec cannot say. Exposes, extends and datapoints are added to the spec's own; where both
 *   describe one DP, the spec's row wins. The description is the spec's name unless given here.
 * @throws {SpecError} listing every problem found
 */
export function defineTuyaDevice(spec, options = {}) {
  validateSpec(spec);
  const {exposes, rows, problems} = describeDatapoints(spec.datapoints);
  if (problems.length) throw new SpecError(problems, `The spec for ${spec.model}`);

  const endpoints = gangEndpoints(spec.datapoints);
  return {
    fingerprint: tuya.fingerprint(spec.zigbeeModel, spec.manufacturerNames),
    model: spec.model,
    vendor: 'Maxsen',
    description: options.description ?? spec.name,
    extend: [
      tuya.modernExtend.tuyaBase({dp: true}),
      ...(Object.keys(endpoints).length ? [m.deviceEndpoints({endpoints})] : []),
      ...(options.extend ?? []),
    ],
    exposes: [...exposes, ...(options.exposes ?? [])],
    meta: {tuyaDatapoints: [...rows, ...(options.datapoints ?? [])]},
  };
}
