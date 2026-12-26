import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceSuite} from './device-suite.mjs';
import {frame} from './harness.mjs';

deviceSuite('example-plug-meter', ({open}) => {
  test('power is read in tenths of a watt', async () => {
    const {report} = await open();
    assert.deepEqual(await report(frame.value(19, 1234)), {power: 123.4});
  });

  test('energy is read in hundredths of a kWh', async () => {
    const {report} = await open();
    assert.deepEqual(await report(frame.value(17, 1050)), {energy: 10.5});
  });

  test('the plug is switched on through DP 1', async () => {
    const {set} = await open();
    assert.deepEqual(await set({state: 'ON'}), [frame.bool(1, true)]);
  });
});
