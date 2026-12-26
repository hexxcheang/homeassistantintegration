// Turns a screen label's text into what ZHC sends for its DP, and back.

/** A refused value as a person would write it. */
export const shown = (value) => (typeof value === 'number' ? String(value) : (JSON.stringify(value) ?? String(value)));

/** The text to send. Zigbee2MQTT parses a payload as JSON, so a text of digits arrives as a number. */
export function asText(value, subject) {
  if (typeof value === 'string' || Number.isFinite(value)) return String(value);
  throw new Error(`${subject} must be text, not ${shown(value)}.`);
}

// ZHC sends a string DP as one byte per character, so UTF-8 bytes go to it as such a string.
const toByteString = (bytes) => bytes.toString('latin1');

/** The bytes of whatever ZHC decoded; a device may report another datatype than its spec says. */
function bytesOf(wire) {
  if (wire == null) return Buffer.alloc(0);
  return typeof wire === 'object' ? Buffer.from(wire) : Buffer.from(String(wire), 'latin1');
}

/** Reads four hex digits per byte, up to the first group that is not a byte. */
function fromHex4(wire) {
  const [digits] = toByteString(bytesOf(wire)).match(/^(?:00[0-9a-f]{2})*/i);
  return Buffer.from(digits.match(/.{4}/g)?.map((group) => Number.parseInt(group, 16)) ?? []);
}

const ENCODINGS = {
  // The encoding of ZHC's own M8Pro screen switch.
  'utf8-hex4': {
    pack: (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(4, '0')).join(''),
    unpack: fromHex4,
  },
  utf8: {pack: toByteString, unpack: bytesOf},
  // ZHC sends an array as a raw DP.
  'utf8-raw': {pack: (bytes) => [...bytes], unpack: bytesOf},
};

/**
 * @param {{encoding: 'utf8-hex4'|'utf8'|'utf8-raw', maxLength: number, maxUnit: 'bytes'|'chars'}} settings
 */
export function labelConverter({encoding, maxLength, maxUnit}) {
  const {pack, unpack} = ENCODINGS[encoding];
  return {
    to: (value) => {
      const text = asText(value, 'The label');
      const bytes = Buffer.from(text, 'utf8');
      const length = maxUnit === 'bytes' ? bytes.length : [...text].length;
      if (length > maxLength) {
        throw new Error(`The label "${text}" is too long: this device allows ${maxLength} ${maxUnit}.`);
      }
      return pack(bytes);
    },
    // With `stream`, a character cut off at the end is left out instead of shown as a replacement mark.
    from: (wire) => new TextDecoder().decode(unpack(wire), {stream: true}),
  };
}
