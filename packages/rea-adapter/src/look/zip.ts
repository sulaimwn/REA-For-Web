// Files out of a ZIP, such as an Android app, without holding all of it in memory. The list at its end says where each
// one is. Everything in there may be made up: places are checked against the file, and nothing grows past a limit.

/** A file that's read a part at a time. */
export interface Source { size: number; read(at: number, bytes: number): Promise<Uint8Array> }
export interface ZipEntry { name: string; method: number; packed: number; size: number; at: number; /** The file it's in, when that's another one. */ source?: Source }

const MOST = { list: 32 * 1024 * 1024, files: 200_000 };
/** The most that one byte of packed data can hold. */
const TIGHTEST = 1_032;

export class Zip {
  readonly files = new Map<string, ZipEntry>();
  /** The files it was put together from, when it's more than one. */
  readonly parts: string[] = [];
  private constructor(private readonly source: Source) {}

  /** Null when it isn't one, or its list can't be read. */
  static async open(source: Source): Promise<Zip | null> {
    const length = Math.min(source.size, 22 + 0xffff);
    const tail = await source.read(source.size - length, length);
    const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let end = tail.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) return null;
    const [bytes, from] = [v.getUint32(end + 12, true), v.getUint32(end + 16, true)];
    if (bytes > MOST.list || from + bytes > source.size) return null;
    const list = await source.read(from, bytes);
    const d = new DataView(list.buffer, list.byteOffset, list.byteLength);
    const zip = new Zip(source);
    const letters = new TextDecoder();
    for (let at = 0; at + 46 <= list.length && d.getUint32(at, true) === 0x02014b50 && zip.files.size < MOST.files;) {
      const nameLength = d.getUint16(at + 28, true);
      const name = letters.decode(list.subarray(at + 46, at + 46 + nameLength));
      // Of two files with one name, Android takes the first.
      if (!zip.files.has(name)) zip.files.set(name, { name, method: d.getUint16(at + 10, true), packed: d.getUint32(at + 20, true), size: d.getUint32(at + 24, true), at: d.getUint32(at + 42, true) });
      at += 46 + nameLength + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
    }
    return zip;
  }

  /** The same ZIP with some of its files under other names, and without the rest. */
  within(nameOf: (name: string) => string | null): Zip {
    const zip = new Zip(this.source);
    for (const [name, entry] of this.files) { const as = nameOf(name); if (as !== null && !zip.files.has(as)) zip.files.set(as, entry); }
    return zip;
  }

  /** A file inside as a file of its own. One that isn't packed is read where it is. */
  async inner(name: string, most: number): Promise<Source | null> {
    const f = this.files.get(name);
    if (!f) return null;
    const from = f.method === 0 && f.packed === f.size ? await this.start(f) : null;
    if (from !== null) { const source = f.source ?? this.source; return { size: f.size, read: (at, bytes) => source.read(from + at, Math.max(0, Math.min(bytes, f.size - at))) }; }
    const bytes = await this.read(name, most);
    return bytes && { size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) };
  }
  /** Adds the files of another ZIP. One whose name is taken goes under the other's name: `split_camera.apk/classes.dex`. */
  add(other: Zip, name: string): void {
    for (const [path, entry] of other.files) { const as = this.files.has(path) ? `${name}/${path}` : path; if (!this.files.has(as) && this.files.size < MOST.files) this.files.set(as, { ...entry, source: entry.source ?? other.source }); }
  }
  /** Where a file's bytes start. */
  private async start(f: ZipEntry): Promise<number | null> {
    const source = f.source ?? this.source;
    const head = await source.read(f.at, 30);
    if (head.length < 30) return null;
    const from = f.at + 30 + (head[26]! | (head[27]! << 8)) + (head[28]! | (head[29]! << 8));
    return from + f.packed > source.size ? null : from;
  }

  /** What's in a file. Null when it isn't there, is bigger than that, or can't be unpacked. */
  async read(name: string, most = 256 * 1024 * 1024): Promise<Uint8Array | null> {
    const f = this.files.get(name);
    if (!f || f.size > most || f.packed > most || (f.method === 0 && f.packed !== f.size)) return null;
    const from = await this.start(f);
    if (from === null) return null;
    const packed = await (f.source ?? this.source).read(from, f.packed);
    if (f.method === 0) return packed;
    return f.method === 8 ? unpack(packed, f.size).catch(() => null) : null;
  }
}

async function unpack(packed: Uint8Array, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(Math.min(size, packed.length * TIGHTEST));
  const reader = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const piece = value.subarray(0, out.length - at);
    out.set(piece, at);
    at += piece.length;
    if (at === out.length) { await reader.cancel(); break; }
  }
  return at === out.length ? out : out.subarray(0, at);
}
