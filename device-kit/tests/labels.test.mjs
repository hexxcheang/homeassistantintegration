import assert from 'node:assert/strict';
import {test} from 'node:test';
import {labelConverter} from '../src/lib/labels.mjs';
import {LABEL_ENCODINGS} from '../src/lib/spec.mjs';

const roomy = (encoding) => labelConverter({encoding, maxLength: 100, maxUnit: 'bytes'});
const TEXT = 'Lampu 灯';
const BYTES = [...Buffer.from(TEXT, 'utf8')];
const oneCharacterPerByte = String.fromCharCode(...BYTES);

test('utf8-hex4 writes four hex digits per UTF-8 byte, and reads them back', () => {
  const label = roomy('utf8-hex4');
  assert.equal(label.to('Hi'), '00480069');
  assert.equal(label.from('00480069'), 'Hi');
  // The hex digits are in small letters.
  assert.equal(label.to('ü'), '00c300bc');
  assert.equal(label.from('00c300bc'), 'ü');
  assert.equal(label.from(label.to(TEXT)), TEXT);
});

test('utf8 hands ZHC one character per UTF-8 byte', () => {
  const label = roomy('utf8');
  assert.equal(label.to(TEXT), oneCharacterPerByte);
  assert.equal(label.from(oneCharacterPerByte), TEXT);
});

test('utf8-raw hands ZHC the UTF-8 bytes as an array, which it sends as a raw DP', () => {
  const label = roomy('utf8-raw');
  assert.deepEqual(label.to(TEXT), BYTES);
  assert.equal(label.from(Buffer.from(BYTES)), TEXT);
});

for (const encoding of LABEL_ENCODINGS) {
  test(`${encoding}: a limit in bytes counts the text's UTF-8 bytes`, () => {
    const label = labelConverter({encoding, maxLength: 6, maxUnit: 'bytes'});
    assert.equal(label.from(label.to('灯灯')), '灯灯');
    assert.throws(() => label.to('灯灯a'), {message: 'The label "灯灯a" is too long: this device allows 6 bytes.'});
  });

  test(`${encoding}: a limit in chars counts characters, whatever their size`, () => {
    const label = labelConverter({encoding, maxLength: 6, maxUnit: 'chars'});
    for (const text of ['灯灯灯灯灯灯', '💡💡💡💡💡💡']) assert.equal(label.from(label.to(text)), text);
    assert.throws(() => label.to('灯灯灯灯灯灯灯'), {
      message: 'The label "灯灯灯灯灯灯灯" is too long: this device allows 6 chars.',
    });
  });

  test(`${encoding}: an empty label is allowed`, () => {
    assert.equal(roomy(encoding).from(roomy(encoding).to('')), '');
  });

  // Zigbee2MQTT parses a payload as JSON, so the label "12" arrives as a number.
  test(`${encoding}: a label of digits arrives as a number and is still text`, () => {
    assert.equal(roomy(encoding).from(roomy(encoding).to(12)), '12');
  });

  test(`${encoding}: a value that is not text is refused`, () => {
    const cases = [[null, 'null'], [undefined, 'undefined'], [true, 'true'], [Number.NaN, 'NaN'], [['a'], '["a"]']];
    for (const [value, shown] of cases) {
      assert.throws(() => roomy(encoding).to(value), {message: `The label must be text, not ${shown}.`});
    }
  });

  test(`${encoding}: odd input never throws`, () => {
    for (const wire of ['', '0', '004', '0048zz', '12345', 'ÿþ', Buffer.from([0xe7, 0x81]), Buffer.alloc(0), 7, true, null, undefined]) {
      assert.equal(typeof roomy(encoding).from(wire), 'string');
    }
  });
}

test('a cut-off wire value gives the part that can be read', () => {
  assert.equal(roomy('utf8-hex4').from('0048006'), 'H');
  assert.equal(roomy('utf8-hex4').from('00480069zzzz'), 'Hi');
  const cut = BYTES.slice(0, -1);
  assert.equal(roomy('utf8').from(String.fromCharCode(...cut)), 'Lampu ');
  assert.equal(roomy('utf8-raw').from(Buffer.from(cut)), 'Lampu ');
});
