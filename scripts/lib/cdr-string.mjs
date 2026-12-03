/* global TextDecoder, TextEncoder */
// Decodes a ROS 2 `std_msgs/msg/String` serialized as CDR (what rosbag2 writes to MCAP), so the
// replay converter needs no ROS message library (igor-amr design 10).
//
// Layout: a 4-byte encapsulation header (0x00 0x01 = little endian CDR, 0x00 0x00 = big endian;
// the last two bytes are options), then the string as a uint32 length that counts the trailing
// NUL, the UTF-8 bytes and the NUL. Anything else is refused with a reason.

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Largest string accepted (a UI frame is about 1 KB, an event under 4 KB). */
export const MAX_STRING_BYTES = 1 << 20;

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeCdrString(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('CDR data must be a Uint8Array');
  if (bytes.length < 9) throw new Error(`CDR string too short (${bytes.length} bytes)`);
  if (bytes[0] !== 0 || (bytes[1] !== 0 && bytes[1] !== 1)) {
    throw new Error(
      `unsupported CDR encapsulation 0x${bytes[0].toString(16).padStart(2, '0')}${bytes[1].toString(16).padStart(2, '0')} (plain CDR only)`,
    );
  }
  const little = bytes[1] === 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(4, little);
  if (length < 1) throw new Error('CDR string length must count the trailing NUL');
  if (length > MAX_STRING_BYTES) throw new Error(`CDR string too long (${length} bytes)`);
  if (8 + length > bytes.length) {
    throw new Error(`CDR string length ${length} runs past the message (${bytes.length} bytes)`);
  }
  if (bytes[8 + length - 1] !== 0) throw new Error('CDR string is not NUL-terminated');
  return utf8.decode(bytes.subarray(8, 8 + length - 1));
}

/**
 * Encodes a string the way rosbag2 does (little endian), for tests and fixtures.
 * @param {string} text
 * @returns {Uint8Array}
 */
export function encodeCdrString(text) {
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(8 + body.length + 1 + ((4 - ((body.length + 1) % 4)) % 4));
  out[1] = 1;
  new DataView(out.buffer).setUint32(4, body.length + 1, true);
  out.set(body, 8);
  return out;
}
