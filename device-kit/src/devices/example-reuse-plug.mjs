import spec from '../../datapoints/example-reuse-plug.json' with {type: 'json'};
import {brandedReuse} from '../lib/reuse.mjs';

export default await brandedReuse(spec, {description: 'Rebranded metering smart plug (fictional example)'});
