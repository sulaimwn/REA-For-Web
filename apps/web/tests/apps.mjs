// Small, real-shaped files for the upload tests: archives and programs, made here byte by byte.
import { deflateRawSync } from 'node:zlib';

export const u32 = (n, little = true) => { const b = Buffer.alloc(4); little ? b.writeUInt32LE(n) : b.writeUInt32BE(n); return b; };
export const file = (bytes, name) => new File([bytes], name);

/** `{ 'main.js': 'x', dir: { 'a.node': UNPACKED } }` → an .asar archive. */
export const UNPACKED = { unpacked: true };
export function asar(tree) {
  let at = 0;
  const bodies = [];
  const walk = (t) => ({ files: Object.fromEntries(Object.entries(t).map(([name, v]) => {
    if (v === UNPACKED) return [name, { size: 5, unpacked: true }];
    if (typeof v !== 'string') return [name, walk(v)];
    const entry = { size: Buffer.byteLength(v), offset: String(at) };
    at += entry.size;
    bodies.push(Buffer.from(v));
    return [name, entry];
  })) });
  const json = Buffer.from(JSON.stringify(walk(tree)));
  const pad = (4 - (json.length % 4)) % 4;
  const size = 8 + json.length + pad;
  return Buffer.concat([u32(4), u32(size), u32(size - 4), u32(json.length), json, Buffer.alloc(pad), ...bodies]);
}
/** What an .asar holds, read back: path → text, or null for a file outside it. */
export async function readAsar(blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const base = 8 + bytes.readUInt32LE(4);
  const out = {};
  const walk = (entry, path) => {
    for (const [name, child] of Object.entries(entry.files)) {
      const at = path ? `${path}/${name}` : name;
      if (child.files) walk(child, at);
      else out[at] = child.unpacked ? null : bytes.subarray(base + Number(child.offset), base + Number(child.offset) + child.size).toString();
    }
  };
  walk(JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString()), '');
  return out;
}

/** `[[name, bytes, deflate?], …]` → a ZIP file. */
export function zip(files) {
  const parts = [];
  const directory = [];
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

export function elf({ appimage = false, type = 3 } = {}) {
  const b = Buffer.alloc(256);
  Buffer.from('7f454c4602010100', 'hex').copy(b);
  if (appimage) b.write('AI\x02', 8, 'latin1');
  b.writeUInt16LE(type, 16);
  return b;
}
/** A one-processor Mac program that loads one library. */
export function macho(library = '/usr/lib/libSystem.B.dylib', cpu = 0x0100000c) {
  const name = Buffer.alloc(80);
  name.write(library);
  const command = Buffer.concat([u32(0xc), u32(104), u32(24), u32(0), u32(0), u32(0), name]);
  return Buffer.concat([Buffer.from('cffaedfe', 'hex'), u32(cpu), u32(0), u32(2), u32(1), u32(command.length), u32(0), u32(0), command, Buffer.alloc(200)]);
}
/** Two Mac programs in one file, laid out as `lipo -create` does. */
export function universal(intel, arm) {
  const page = 16384;
  const second = Math.ceil((page + intel.length) / page) * page;
  const out = Buffer.alloc(second + arm.length);
  Buffer.concat([[0xcafebabe], [2], [0x01000007, 3, page, intel.length, 14], [0x0100000c, 0, second, arm.length, 14]].flat().map((n) => u32(n, false))).copy(out);
  intel.copy(out, page);
  arm.copy(out, second);
  return out;
}

/** A folder as the browser hands it over when it's dropped: nested objects of text, bytes or folders. */
export function folder(name, tree) {
  const isFolder = (v) => typeof v === 'object' && !Buffer.isBuffer(v);
  const entry = (n, v) => (isFolder(v) ? folder(n, v) : { name: n, isFile: true, isDirectory: false, file: (ok) => ok(new File([v], n)) });
  const find = (path) => path.split('/').reduce((at, step) => (at && isFolder(at) ? at[step] : undefined), tree);
  return {
    name, isFile: false, isDirectory: true,
    // Browsers hand out at most 100 entries at a time.
    createReader: () => { const all = Object.entries(tree).map(([n, v]) => entry(n, v)); return { readEntries: (ok) => ok(all.splice(0, 100)) }; },
    getFile: (path, _options, ok, no) => { const v = find(path); if (v === undefined || isFolder(v)) no(new Error('NotFound')); else ok(entry(path.split('/').at(-1), v)); },
    getDirectory: (path, _options, ok, no) => { const v = find(path); if (v === undefined || !isFolder(v)) no(new Error('NotFound')); else ok(folder(path.split('/').at(-1), v)); },
  };
}
