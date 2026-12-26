// The checksum that ZIP, 7z and most other archives keep of each file, four bytes at a time.
const TABLES = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const;
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; TABLES[0][i] = c; }
for (let k = 1; k < 4; k++) for (let i = 0; i < 256; i++) { const c = TABLES[k - 1]![i]!; TABLES[k]![i] = (c >>> 8) ^ TABLES[0][c & 0xff]!; }

export function crc32(bytes: Uint8Array, from = 0): number {
  const [a, b, c, d] = TABLES;
  let [sum, at] = [~from, 0];
  for (const end = bytes.length - 3; at < end; at += 4) {
    sum ^= bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24);
    sum = d[sum & 0xff]! ^ c[(sum >>> 8) & 0xff]! ^ b[(sum >>> 16) & 0xff]! ^ a[sum >>> 24]!;
  }
  for (; at < bytes.length; at++) sum = (sum >>> 8) ^ a[(sum ^ bytes[at]!) & 0xff]!;
  return ~sum >>> 0;
}
