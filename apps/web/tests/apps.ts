// Small, real-shaped files for the upload tests: archives and programs, made here byte by byte.
import { deflateRawSync, gzipSync } from 'node:zlib';

export const u32 = (n: number, little = true): Buffer => { const b = Buffer.alloc(4); if (little) b.writeUInt32LE(n); else b.writeUInt32BE(n); return b; };
export const file = (bytes: Buffer, name: string): File => new File([new Uint8Array(bytes)], name);

/** A file the archive lists but keeps outside itself. */
export const UNPACKED = Symbol('unpacked');
interface AppTree { [name: string]: string | Buffer | typeof UNPACKED | AppTree }
interface Entry { files?: Record<string, Entry>; size?: number; offset?: string; unpacked?: boolean }

/** `{ 'main.js': 'x', dir: { 'a.node': UNPACKED } }` → an .asar archive. */
export function asar(tree: AppTree): Buffer {
  let at = 0;
  const bodies: Buffer[] = [];
  const walk = (t: AppTree): Entry => ({ files: Object.fromEntries(Object.entries(t).map(([name, v]): [string, Entry] => {
    if (v === UNPACKED) return [name, { size: 5, unpacked: true }];
    if (typeof v !== 'string' && !Buffer.isBuffer(v)) return [name, walk(v as AppTree)];
    const body = typeof v === 'string' ? Buffer.from(v) : v;
    const entry = { size: body.length, offset: String(at) };
    at += entry.size;
    bodies.push(body);
    return [name, entry];
  })) });
  const json = Buffer.from(JSON.stringify(walk(tree)));
  const pad = (4 - (json.length % 4)) % 4;
  const size = 8 + json.length + pad;
  return Buffer.concat([u32(4), u32(size), u32(size - 4), u32(json.length), json, Buffer.alloc(pad), ...bodies]);
}
/** What an .asar holds, read back: path → text, or null for a file outside it. */
export async function readAsar(blob: Blob): Promise<Record<string, string | null>> {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const base = 8 + bytes.readUInt32LE(4);
  const out: Record<string, string | null> = {};
  const walk = (entry: Entry, path: string) => {
    for (const [name, child] of Object.entries(entry.files!)) {
      const at = path ? `${path}/${name}` : name;
      if (child.files) walk(child, at);
      else out[at] = child.unpacked ? null : bytes.subarray(base + Number(child.offset), base + Number(child.offset) + child.size!).toString();
    }
  };
  walk(JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString()) as Entry, '');
  return out;
}

/** `[[name, bytes, deflate?], …]` → a ZIP file. */
/** The archive that npm sends around: tar, with gzip around it. */
export function tgz(files: [name: string, data: Buffer][]): Buffer {
  const blocks = files.flatMap(([name, data]) => {
    const head = Buffer.alloc(512);
    const say = (text: string, at: number) => { head.write(text, at, 'latin1'); };
    say(name, 0); say('0000644\0', 100); say('0000000\0', 108); say('0000000\0', 116); say(`${data.length.toString(8).padStart(11, '0')}\0`, 124); say('00000000000\0', 136); say('        ', 148); say('0', 156); say('ustar\u000000', 257);
    say(`${head.reduce((n, b) => n + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return [head, data, Buffer.alloc((512 - (data.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

export function zip(files: [name: string, data: Buffer, deflate?: boolean][]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const [name, data, deflate] of files) {
    const n = Buffer.from(name);
    const body = deflate ? deflateRawSync(data) : data;
    const common = Buffer.concat([Buffer.from([20, 0, 0, 0, deflate ? 8 : 0, 0, 0, 0, 0, 0]), u32(0), u32(body.length), u32(data.length)]);
    const local = Buffer.concat([u32(0x04034b50), common, Buffer.from([n.length, 0, 0, 0]), n, body]);
    directory.push(Buffer.concat([u32(0x02014b50), Buffer.from([20, 0]), common, Buffer.from([n.length, 0, 0, 0, 0, 0, 0, 0, 0, 0]), u32(0), u32(at), n]));
    parts.push(local);
    at += local.length;
  }
  const d = Buffer.concat(directory);
  return Buffer.concat([...parts, d, u32(0x06054b50), Buffer.from([0, 0, 0, 0, files.length, 0, files.length, 0]), u32(d.length), u32(at), Buffer.from([0, 0])]);
}

export function elf({ appimage = false, type = 3 } = {}): Buffer {
  const b = Buffer.alloc(256);
  Buffer.from('7f454c4602010100', 'hex').copy(b);
  if (appimage) b.write('AI\x02', 8, 'latin1');
  b.writeUInt16LE(type, 16);
  return b;
}
/** A one-processor Mac program that loads one library. */
export function macho(library = '/usr/lib/libSystem.B.dylib', cpu = 0x0100000c): Buffer {
  const name = Buffer.alloc(80);
  name.write(library);
  const command = Buffer.concat([u32(0xc), u32(104), u32(24), u32(0), u32(0), u32(0), name]);
  return Buffer.concat([Buffer.from('cffaedfe', 'hex'), u32(cpu), u32(0), u32(2), u32(1), u32(command.length), u32(0), u32(0), command, Buffer.alloc(200)]);
}
/** Two Mac programs in one file, laid out as `lipo -create` does. */
export function universal(intel: Buffer, arm: Buffer): Buffer {
  const page = 16384;
  const second = Math.ceil((page + intel.length) / page) * page;
  const out = Buffer.alloc(second + arm.length);
  Buffer.concat([0xcafebabe, 2, 0x01000007, 3, page, intel.length, 14, 0x0100000c, 0, second, arm.length, 14].map((n) => u32(n, false))).copy(out);
  intel.copy(out, page);
  arm.copy(out, second);
  return out;
}

/** .NET's starter: a Windows program that knows its own kind by the path in it, with the files of the real one behind it. */
export function dotnetStarter(files: { name: string; data: Buffer; kind: number }[] = []): Buffer {
  const b = Buffer.alloc(0x800);
  b.write('MZ');
  b.writeUInt32LE(0x80, 0x3c);
  b.write('PE\0\0', 0x80, 'latin1');
  b.writeUInt16LE(0x8664, 0x84);
  b.writeUInt16LE(1, 0x86);
  b.writeUInt16LE(240, 0x94);
  b.writeUInt16LE(0x20b, 0x98);
  b.writeUInt32LE(16, 0x98 + 108);
  b.writeUInt32LE(0x1000, 0x98 + 112 + 6 * 8);
  b.writeUInt32LE(28, 0x98 + 112 + 6 * 8 + 4);
  b.write('.data', 0x188);
  [0x400, 0x1000, 0x400, 0x400].forEach((n, i) => b.writeUInt32LE(n, 0x190 + i * 4));
  b.writeUInt32LE(2, 0x400 + 12);
  b.writeUInt32LE(80, 0x400 + 16);
  b.writeUInt32LE(0x480, 0x400 + 24);
  b.write('RSDS', 0x480);
  b.write('D:\\a\\_work\\1\\s\\singlefilehost.pdb', 0x480 + 24);
  if (!files.length) return b;
  Buffer.from('8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae', 'hex').copy(b, 0x608);
  const long = (n: number) => { const l = Buffer.alloc(8); l.writeBigInt64LE(BigInt(n)); return l; };
  const text = (s: string) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]);
  let at = b.length;
  const bodies = files.map(({ data }) => deflateRawSync(data));
  const list = files.map(({ name, data, kind }, i) => { const entry = Buffer.concat([long(at), long(data.length), long(bodies[i]!.length), Buffer.from([kind]), text(name)]); at += bodies[i]!.length; return entry; });
  b.writeBigInt64LE(BigInt(at), 0x600);
  return Buffer.concat([b, ...bodies, u32(6), u32(0), u32(files.length), text('bundle-id'), Buffer.alloc(40), ...list]);
}

interface Folder { [name: string]: string | Buffer | Folder }
/** A folder as the browser hands it over when it's dropped. */
export function folder(name: string, tree: Folder): FileSystemDirectoryEntry {
  type Item = Folder[string];
  const isFolder = (v: Item | undefined): v is Folder => typeof v === 'object' && !Buffer.isBuffer(v);
  const entry = (n: string, v: Item): unknown => (isFolder(v) ? folder(n, v) : { name: n, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File([typeof v === 'string' ? v : new Uint8Array(v)], n)) });
  const find = (path: string) => path.split('/').reduce<Item | undefined>((at, step) => (isFolder(at) ? at[step] : undefined), tree);
  return {
    name, isFile: false, isDirectory: true,
    // Browsers hand out at most 100 entries at a time.
    createReader: () => { const all = Object.entries(tree).map(([n, v]) => entry(n, v)); return { readEntries: (ok: (e: unknown[]) => void) => ok(all.splice(0, 100)) }; },
    getFile: (path: string, _o: object, ok: (e: unknown) => void, no: (e: Error) => void) => { const v = find(path); if (v === undefined || isFolder(v)) no(new Error('NotFound')); else ok(entry(path.split('/').at(-1)!, v)); },
    getDirectory: (path: string, _o: object, ok: (e: unknown) => void, no: (e: Error) => void) => { const v = find(path); if (!isFolder(v)) no(new Error('NotFound')); else ok(folder(path.split('/').at(-1)!, v)); },
  } as unknown as FileSystemDirectoryEntry;
}
