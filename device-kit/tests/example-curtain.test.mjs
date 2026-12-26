import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceSuite} from './device-suite.mjs';
import {frame} from './harness.mjs';

deviceSuite('example-curtain', ({open}) => {
  test('OPEN is sent to DP 1', async () => {
    const {set} = await open();
    assert.deepEqual(await set({state: 'OPEN'}), [frame.enum(1, 0)]);
  });

  test('a position is sent to DP 2, not to the DP that only reports', async () => {
    const {set} = await open();
    assert.deepEqual(await set({position: 40}), [frame.value(2, 40)]);
  });

  test('a position report on DP 3 gives the position, and the state with it', async () => {
    const {report} = await open();
    assert.deepEqual(await report(frame.value(3, 75)), {position: 75, state: 'OPEN'});
  });
});
