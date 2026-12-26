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

/** The mark of a program or a library, a piece at a time: some have a hundred million bytes. Every piece but the last has a multiple of four. */
export function printer(size: number): { add(piece: Uint8Array): void; done(): string } {
  let [a, b] = [0xdeadbeef ^ size, 0x41c6ce57];
  return {
    add(piece) {
      const even = piece.byteOffset % 4 ? piece.slice() : piece;
      const words = new Int32Array(even.buffer, even.byteOffset, even.length >> 2);
      for (let i = 0; i < words.length; i++) {
        a = Math.imul(a ^ words[i]!, 2654435761);
        b = Math.imul((b << 13) | (b >>> 19), 5) ^ words[i]!;
      }
      for (let i = words.length * 4; i < piece.length; i++) a = Math.imul(a ^ piece[i]!, 2654435761);
    },
    done: () => mark(a, b),
  };
}
export function printOfBytes(bytes: Uint8Array): string { const p = printer(bytes.length); p.add(bytes); return p.done(); }
