// Runs the real Zigbee2MQTT with all its extensions. Only two things are not real: the radio (zigbee-herdsman's
// controller and adapter) and the MQTT client. The devices are real zigbee-herdsman ones, already "interviewed".
import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {basename, join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const TUYA = 'manuSpecificTuya';

const configuration = (devices) => `version: 5
homeassistant: {enabled: true}
frontend: {enabled: false}
mqtt: {base_topic: zigbee2mqtt, server: 'mqtt://localhost'}
serial: {port: /dev/null, adapter: ember}
advanced:
  log_output: []
  log_level: debug
  network_key: [1, 3, 5, 7, 9, 11, 13, 15, 0, 2, 4, 6, 8, 10, 12, 13]
  pan_id: 6754
  ext_pan_id: [221, 221, 221, 221, 221, 221, 221, 221]
  channel: 11
  last_seen: disable
devices:
${devices.map(({ieeeAddr, name}) => `  '${ieeeAddr}': {friendly_name: ${name}}`).join('\n')}
`;

/** Creates the devices in zigbee-herdsman, with an adapter that keeps every frame in `sent` and sends none. */
function createDevices(require, devices, sent) {
  const {Entity} = require('zigbee-herdsman/dist/controller/model/entity');
  const {Device} = require('zigbee-herdsman/dist/controller/model/device');
  let ids = 0;
  Entity.injectDatabase({
    *getEntriesIterator() {}, newID: () => (ids += 1), insert() {}, update() {}, has: () => true, remove() {}, write() {},
  });
  Entity.injectAdapter({
    hasZdoMessageOverhead: false,
    async sendZclFrameToEndpoint(ieeeAddr, networkAddress, endpoint, frame) {
      sent.push({ieeeAddr, cluster: frame.cluster.name, command: frame.command.name, payload: frame.payload});
    },
    async sendZdo() { throw new Error('This check has no radio.'); },
    waitFor: () => ({promise: new Promise(() => {}), cancel() {}}),
  });

  Device.create('Coordinator', '0x00124b00120144ae', 0, 0, 'Maxsen', 'Mains', 'fake', 'SUCCESSFUL').createEndpoint(1);
  const created = devices.map(({ieeeAddr, name, zigbeeModel, manufacturerName, clusters}, index) => {
    const device = Device.create(
      'Router', ieeeAddr, 100 + index, 0x1002, manufacturerName, 'Mains (single phase)', zigbeeModel, 'SUCCESSFUL',
    );
    const endpoint = device.createEndpoint(1);
    endpoint.inputClusters = clusters;
    endpoint.outputClusters = [10, 25];
    return [name, device];
  });
  return {Device, created: new Map(created)};
}

/** Puts `exports` in the place of what a module of Zigbee2MQTT would load under this name. */
function replaceModule(require, name, exports) {
  require(name);
  require.cache[require.resolve(name)].exports = exports;
}

/**
 * Starts Zigbee2MQTT with these converter files in its external_converters folder.
 * @param {string} app the folder of an installed zigbee2mqtt
 * @param {string} data an unused folder for its data
 * @param {string[]} converters files to copy in
 * @param {{ieeeAddr: string, name: string, zigbeeModel: string, manufacturerName: string, clusters: number[]}[]} devices
 */
export async function startZigbee2MQTT({app, data, converters, devices}) {
  const folder = join(data, 'external_converters');
  await mkdir(folder, {recursive: true});
  for (const file of converters) await copyFile(file, join(folder, basename(file)));
  await writeFile(join(data, 'configuration.yaml'), configuration(devices));
  process.env.ZIGBEE2MQTT_DATA = data;

  // Everything is looked up from Zigbee2MQTT's own folder, so it is Zigbee2MQTT's own version of it.
  const require = createRequire(join(app, 'dist', 'controller.js'));
  const herdsman = require('zigbee-herdsman');
  const sent = [];
  const {Device, created} = createDevices(require, devices, sent);

  const radio = Object.assign(new EventEmitter(), {
    start: () => 'resumed',
    stop() {},
    isStopping: () => false,
    getDevicesByType: (type) => Device.byType(type),
    getDevicesIterator: (predicate) => Device.allIterator(predicate),
    getGroupsIterator: () => [].values(),
    getGroupByID() {},
    getDeviceByIeeeAddr: (address) => Device.byIeeeAddr(address),
    getDeviceByNetworkAddress: (address) => Device.byNetworkAddress(address),
    getCoordinatorVersion: () => ({type: 'fake', meta: {}}),
    getNetworkParameters: () => ({panID: 1, extendedPanID: '0x0', channel: 11}),
    getPermitJoin: () => false,
    getPermitJoinEnd() {},
  });
  function RadioController() { return radio; }
  const fakeHerdsman = Object.fromEntries(Object.keys(herdsman).map((key) => [key, herdsman[key]]));
  replaceModule(require, 'zigbee-herdsman', Object.defineProperty({...fakeHerdsman, Controller: RadioController}, '__esModule', {value: true}));

  const published = [];
  const client = Object.assign(new EventEmitter(), {
    options: {}, queue: [], stream: {setMaxListeners() {}}, reconnecting: false, disconnecting: false, disconnected: false,
    async publishAsync(topic, payload) { published.push({topic, payload: String(payload)}); },
    async subscribeAsync() {}, async unsubscribeAsync() {}, async endAsync() {},
  });
  replaceModule(require, 'mqtt', Object.defineProperty({connectAsync: async () => client}, '__esModule', {value: true}));

  const logs = [];
  const {default: logger} = require('./util/logger');
  for (const level of ['error', 'warning', 'info', 'debug']) {
    const log = logger[level].bind(logger);
    logger[level] = (message, namespace) => {
      logs.push({level, text: typeof message === 'function' ? message() : message});
      log(message, namespace);
    };
  }

  const {Controller} = require('./controller');
  const controller = new Controller(async () => {}, async () => {});
  await controller.start();
  // Zigbee2MQTT handles a message in several steps and says nowhere that it is done.
  const settle = () => wait(150);
  await settle();

  let sequence = 0;
  /** What is sent, published and complained about while `action` is handled. */
  async function during(name, action) {
    const from = [sent.length, published.length, logs.length];
    action();
    await settle();
    return {
      sent: sent.slice(from[0]).filter(({ieeeAddr}) => ieeeAddr === created.get(name).ieeeAddr),
      state: Object.assign({}, ...published.slice(from[1])
        .filter(({topic}) => topic === `zigbee2mqtt/${name}`).map(({payload}) => JSON.parse(payload))),
      problems: complaints(logs.slice(from[2])),
    };
  }
  const receive = (name, message) => during(name, () => {
    sequence += 1;
    const device = created.get(name);
    radio.emit('message', {
      device, endpoint: device.endpoints[0], linkquality: 90, groupID: 0, wasBroadcast: false, destinationEndpoint: 1,
      meta: {zclTransactionSequenceNumber: sequence}, ...message,
    });
  });

  const {Zcl} = herdsman;
  return {
    folder,
    logs,
    problems: () => complaints(logs),
    /** Zigbee2MQTT's own device, which knows its definition. */
    device: (name) => controller.zigbee.resolveEntity(name),
    /** Sends an MQTT `set` message to a device. */
    set: (name, values) =>
      during(name, () => client.emit('message', `zigbee2mqtt/${name}/set`, Buffer.from(JSON.stringify(values)))),
    /** Delivers a Tuya report, made into bytes and read back by the real frame code. */
    tuyaReport(name, dps) {
      const cluster = Zcl.Utils.getCluster(TUYA);
      const dpValues = dps.map(({dp, datatype, data}) => ({dp, datatype, data: Buffer.from(data)}));
      const bytes = Zcl.Frame.create(
        Zcl.FrameType.SPECIFIC, Zcl.Direction.SERVER_TO_CLIENT, true, undefined, 1, 'dataReport', cluster,
        {seq: sequence + 1, dpValues}, {},
      ).toBuffer();
      const {payload} = Zcl.Frame.fromBuffer(cluster.ID, Zcl.Header.fromBuffer(bytes), bytes, {});
      return receive(name, {type: 'commandDataReport', cluster: TUYA, data: payload});
    },
    /** Delivers a report of ordinary attributes. */
    attributeReport: (name, cluster, data) => receive(name, {type: 'attributeReport', cluster, data}),
    /** Delivers a Tuya device's request for the time. */
    timeRequest: (name) => receive(name, {type: 'commandMcuSyncTime', cluster: TUYA, data: {payloadSize: 1}}),
  };
}

const complaints = (logs) => logs.filter(({level}) => level === 'error' || level === 'warning').map(({text}) => text);
