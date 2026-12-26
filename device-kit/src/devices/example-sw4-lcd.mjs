import spec from '../../datapoints/example-sw4-lcd.json' with {type: 'json'};
import {defineTuyaDevice} from '../lib/define.mjs';

export default defineTuyaDevice(spec, {description: '4-gang screen switch with scene buttons (fictional example)'});
