// A short mark that's the same for the same contents, to tell versions apart. Not for security.

/** Two numbers of 32 bits, stirred by everything there is and put together into one of 53. */
function mark(a: number, b: number): string {
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** How long a text is, and its mark, which doesn't depend on how its lines end. */
export function printOf(text: string): { lines: number; print: string } {
  let [a, b, lines] = [0xdeadbeef, 0x41c6ce57, text.length ? 1 : 0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) continue;
    if (c === 10 && i + 1 < text.length) lines++;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return { lines, print: mark(a, b) };
}

/** The mark of a program or a library. Four bytes at a time: some have a hundred million. */
export function printOfBytes(bytes: Uint8Array): string {
  const even = bytes.byteOffset % 4 ? bytes.slice() : bytes;
  const words = new Int32Array(even.buffer, even.byteOffset, even.length >> 2);
  let [a, b] = [0xdeadbeef ^ bytes.length, 0x41c6ce57];
  for (let i = 0; i < words.length; i++) {
    a = Math.imul(a ^ words[i]!, 2654435761);
    b = Math.imul((b << 13) | (b >>> 19), 5) ^ words[i]!;
  }
  for (let i = words.length * 4; i < bytes.length; i++) a = Math.imul(a ^ bytes[i]!, 2654435761);
  return mark(a, b);
}
