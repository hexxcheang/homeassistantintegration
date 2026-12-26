import {definitions} from 'zigbee-herdsman-converters/devices/tuya';
export default {...definitions.find((d) => d.model === 'M8Pro'), model: 'harness-fixture'};
