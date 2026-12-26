// Go's own list of functions, in each layout it has had. Go itself isn't at hand here, so the lists are put together by
// the rules in its sources (debug/gosym/pclntab.go).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goFunctions, goName } from '../src/look/go.js';
import type { Image } from '../src/look/image.js';

const TEXT = 0x401000;
const NAMES: [offset: number, name: string][] = [[0, 'runtime.main'], [0x40, 'main.main'], [0x90, 'github.com/example/notes/internal/store.(*Store).Save'], [0x120, 'net/http.(*Client).Do']];
/** One list of functions, the way the release with this mark writes it. */
function list(mark: number, size: 4 | 8, start = TEXT): Uint8Array {
  const isNew = mark === 0xfffffff0 || mark === 0xfffffff1;
  const isOldest = mark === 0xfffffffb;
  const b = Buffer.alloc(4_096);
  const word = (at: number, n: number) => { if (size === 8) b.writeBigUInt64LE(BigInt(n), at); else b.writeUInt32LE(n, at); };
  b.writeUInt32LE(mark);
  b[6] = 1; b[7] = size;
  const [names, functions] = isOldest ? [2_000, 8 + size] : [1_000, 2_000];
  const words = isOldest ? [NAMES.length] : isNew ? [NAMES.length, 1, start, names, 0, 0, 0, functions] : [NAMES.length, 1, names, 0, 0, 0, functions];
  words.forEach((n, i) => word(8 + i * size, n));
  let at = names + 16;
  NAMES.forEach(([offset, name], i) => {
    b.write(name, at);
    // Where a function's own record is counts from the list, or in the oldest layout from the start of it all.
    const about = 1_000 + i * 40;
    const record = (isOldest ? 0 : functions) + about;
    if (isNew) { b.writeUInt32LE(offset, functions + i * 8); b.writeUInt32LE(about, functions + i * 8 + 4); b.writeInt32LE(at - names, record + 4); }
    else { word(functions + i * size * 2, TEXT + offset); word(functions + i * size * 2 + size, about); b.writeInt32LE(isOldest ? at : at - names, record + size); }
    at += name.length + 1;
  });
  return new Uint8Array(b);
}
const image = (table: Uint8Array): Image => ({
  format: 'elf', cpu: 'x64', isLibrary: false, entry: null, pieces: [], starts: new Set(), names: new Map(), slots: new Map(), stubs: new Map(), borrowed: [], isFixed: true, about: {},
  areas: [{ name: '.text', from: TEXT, size: 0x1000, bytes: new Uint8Array(0x1000), runs: true }, { name: '.rodata', from: 0x500000, size: 8_192, bytes: Uint8Array.from([...new Uint8Array(64).fill(0xff), ...table]), runs: false }],
});

describe('a Go program', () => {
  it('names all its functions, whichever release made it', () => {
    const want = NAMES.map(([offset, name]) => [TEXT + offset, name]);
    for (const [mark, size] of [[0xfffffff1, 8], [0xfffffff1, 4], [0xfffffff0, 8], [0xfffffffa, 8], [0xfffffffb, 8], [0xfffffffb, 4]] as const) assert.deepEqual([...goFunctions(image(list(mark, size))) ?? []], want, `${mark.toString(16)} ${size}`);
    assert.deepEqual([...goFunctions(image(list(0xfffffff1, 8, 0)))!], want, 'one that can be put anywhere in memory');
    const spoiled = list(0xfffffff1, 8);
    spoiled[8 + 3] = 0xff;
    assert.equal(goFunctions(image(spoiled)), null);
    assert.equal(goFunctions(image(new Uint8Array(200))), null);
  });

  it('calls them by the names people use, and keeps the package apart', () => {
    for (const [full, pack, name] of [
      ['main.main', 'main', 'main.main'], ['net/http.(*Client).Do', 'net/http', 'http.Client.Do'], ['github.com/evanw/esbuild/internal/js_parser.(*parser).visit.func1', 'github.com/evanw/esbuild/internal/js_parser', 'js_parser.parser.visit.func1'],
      ['gopkg.in/yaml%2ev3.Unmarshal', 'gopkg.in/yaml.v3', 'yaml.Unmarshal'], ['github.com/cli/go-gh/v2/pkg/api.NewClient', 'github.com/cli/go-gh/v2/pkg/api', 'api.NewClient'], ['github.com/cli/cli/v2.Run', 'github.com/cli/cli/v2', 'cli.Run'],
      ['slices.SortFunc[go.shape.[]example.com/x.T,go.shape.int]', 'slices', 'slices.SortFunc[…]'], ['type:.eq.github.com/x/y.T', 'type:', 'type:.eq.github.com/x/y.T'], ['runtime.memmove.abi0', 'runtime', 'runtime.memmove'],
    ] as const) assert.deepEqual(goName(full), { package: pack, name }, full);
  });
});
