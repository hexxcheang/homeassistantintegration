import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceSuite} from './device-suite.mjs';
import {frame, requestTime} from './harness.mjs';

deviceSuite('example-sw4-lcd', ({open}) => {
  test('a label for gang 3 is sent to DP 105 as hex digits', async () => {
    const {set} = await open();
    assert.deepEqual(await set({name_l3: 'Dapur'}), [frame.string(105, '00440061007000750072')]);
  });

  test('a label of 13 bytes is refused and nothing is sent', async () => {
    const {set, device} = await open();
    await assert.rejects(set({name_l3: 'Kamar Tidur 2'}), {
      message: 'The label "Kamar Tidur 2" is too long: this device allows 12 bytes.',
    });
    assert.deepEqual(device.endpoints[0].calls, []);
  });

  test('the first scene button reports scene_1', async () => {
    const {report} = await open();
    assert.deepEqual(await report(frame.enum(1, 0)), {action: 'scene_1'});
  });

  test('gang 2 is put into scene mode on DP 19', async () => {
    const {set} = await open();
    assert.deepEqual(await set({mode_l2: 'scene'}), [frame.enum(19, 1)]);
  });

  test('the screen gets the time when it asks for it', async () => {
    const {definition, device} = await open();
    assert.deepEqual((await requestTime(definition, device)).map(({command}) => command), ['mcuSyncTime']);
  });
});
