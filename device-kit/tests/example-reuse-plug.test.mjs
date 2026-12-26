import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceSuite} from './device-suite.mjs';
import {mockDevice, resolve, set} from './harness.mjs';

deviceSuite('example-reuse-plug', ({spec, open}) => {
  const upstream = async () => {
    const device = mockDevice({modelID: spec.zigbeeModel, manufacturerName: spec.manufacturerNames[0]});
    return {device, definition: await resolve(device)};
  };

  test('without the external converter the plug is the upstream device again', async () => {
    assert.equal((await open()).definition.vendor, 'Maxsen');
    const {definition} = await upstream();
    assert.deepEqual({vendor: definition.vendor, model: definition.model}, spec.reuse);
  });

  for (const [property, value, cluster] of [
    ['state', 'ON', 'genOnOff'],
    ['countdown', 60, 'genOnOff'],
    ['child_lock', 'LOCK', 'genOnOff'],
    ['power_outage_memory', 'restore', 'genOnOff'],
  ]) {
    test(`setting ${property} sends what the upstream definition sends`, async () => {
      const ours = await open();
      await ours.set({[property]: value});
      const theirs = await upstream();
      await set(theirs.definition, theirs.device, {[property]: value});
      const {calls} = ours.device.endpoints[0];
      assert.equal(calls[0]?.cluster, cluster, JSON.stringify(calls));
      assert.deepEqual(calls, theirs.device.endpoints[0].calls);
    });
  }

  test('switching on is an ordinary on/off command', async () => {
    const {device, set: send} = await open();
    await send({state: 'ON'});
    assert.equal(device.endpoints[0].calls[0].command, 'on');
  });
});
