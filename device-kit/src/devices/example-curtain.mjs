import spec from '../../datapoints/example-curtain.json' with {type: 'json'};
import {defineTuyaDevice} from '../lib/define.mjs';

export default defineTuyaDevice(spec, {description: 'Curtain motor (fictional example)'});
