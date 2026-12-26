import spec from '../../datapoints/example-plug-meter.json' with {type: 'json'};
import {defineTuyaDevice} from '../lib/define.mjs';

export default defineTuyaDevice(spec, {description: 'Metering smart plug (fictional example)'});
