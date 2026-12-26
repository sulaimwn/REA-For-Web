// What a map says of a compiled program has to be true of it. Each of these was once told wrong of a real program.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { assessEndpoint } from '../src/heuristics.js';
import { elfImage } from '../src/look/elf.js';
import { follow, type Graph } from '../src/look/follow.js';
import type { Borrowed, Image } from '../src/look/image.js';
import { lookAtProgram } from '../src/look/index.js';
import { librariesInside } from '../src/look/inside.js';
import { madeWith } from '../src/look/made-with.js';
import { findMain } from '../src/look/main.js';
import { Pe } from '../src/look/pe.js';
import { peImage } from '../src/look/pe-image.js';
import { isTellingString } from '../src/program-strings.js';
import { hex, smallElf, smallExe } from './helpers/small-program.js';

const bytes = (path: string) => new Uint8Array(readFileSync(new URL(`../../../../fixtures/sample-apps/${path}`, import.meta.url)));
const look = async (b: Uint8Array) => (await lookAtProgram(b, { name: 'program', sha256: 'a'.repeat(64) }))!;
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const ascii = (s: string) => [...new TextEncoder().encode(s), 0];
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u64 = (n: number) => [...u32(n), ...u32(0)];
/** Code with every place that nothing is said of filled with breakpoints, as linkers do. */
const at = (size: number, parts: Record<number, number[]>) => { const out = new Array<number>(size).fill(0xcc); for (const [from, what] of Object.entries(parts)) for (const [i, b] of what.entries()) out[Number(from) + i] = b; return out; };

describe('the texts of a program', () => {
  it('that say where a file is are kept, and the ones about building it aren’t', () => {
    for (const s of ['/etc/shadow', '/etc/ssh/ssh_config', '/dev/net/tun', '~/.ssh/known_hosts', '/Library/LaunchDaemons', '%APPDATA%\\Notes\\notes.db', 'C:\\ProgramData\\Notes', '\\\\server\\share\\notes', 'settings.json', 'my notes.txt', 'Software\\Notes', 'D:\\Games (old)\\save.dat'])
      assert.ok(isTellingString(s), s);
    for (const s of ['L:\\u[;q', 't:\\7F;z', 'C:\\a', '\\\\.\\NUL', '/usr/x86_64-w64-mingw32/include', '/usr/src/mingw-w64/crt/crtexe.c', '/build/glibc/csu/init.c', '/lib64/ld-linux-x86-64.so.2', '/usr/lib/dyld', '/rustc/9fc6b431/library/core/src/fmt/mod.rs', 'C:\\agent\\_work\\1\\s\\notes.cpp', 'Trying to recover by making the file settings.json', '/help', '/a/b', 'Newtonsoft.Json', '\\\\?\\UNC\\', '\\\\.\\pipe\\notes', '\\\\?\\GLOBALROOT%S'])
      assert.ok(!isTellingString(s), s);
  });
  it('that start like an address are one only with a server in them', () => {
    const verdict = (value: string) => assessEndpoint({ value, mechanism: 'string-literal' }).verdict;
    for (const s of ['https://api.example.com/v1', 'https://example.com', 'http://localhost:3000/', 'http://127.0.0.1', 'http://[::1]:8080/x', 'http://files:8080/x', 'https://api.example.com/schemas/v1']) assert.equal(verdict(s), 'plausible', s);
    for (const s of ['http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time', 'http://www.ietf.org/id/draft-holmer-rmcat-01', 'http://%s', 'https://%s/api', 'https://images', 'http://', 'http://winscp.net/schema/session/1.0', 'http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd']) assert.equal(verdict(s), 'unlikely', s);
    // Something is fetched from it, whatever it looks like.
    assert.equal(assessEndpoint({ value: 'http://files/', mechanism: 'call:fetch' }).verdict, 'plausible');
  });
  it('are read to their end, and bytes that only happen to follow one another aren’t a text', async () => {
    const address = ascii('https://notes.example.com/a').slice(0, -1);
    const make = (after: number[]) => look(smallExe({ code: at(0x40, { 0: [0xc3] }), data: [...address, ...after] }));
    assert.deepEqual(ofKind(await make([0]), 'endpoint').map((e) => e.value), ['https://notes.example.com/a']);
    assert.deepEqual(ofKind(await make([0x30, 0x4f, 0x06, 0x03]), 'endpoint'), [], 'the next field of a certificate ran into it');
  });
});

describe('a Windows program', () => {
  it('at the top of memory is read like any other, and to its end', async () => {
    const plain = bytes('tiny-native/tiny-notes.exe');
    const high = plain.slice();
    const v = new DataView(high.buffer);
    v.setBigUint64(v.getUint32(0x3c, true) + 24 + 24, 0xfffff80000000000n, true);
    const names = (p: StudioProject) => ofKind(p, 'native-function').map((f) => f.name.replace(/^FUN_\w+/u, 'FUN')).sort();
    assert.deepEqual(names(await look(high)), names(await look(plain)));
  });

  it('hands its windows and threads a function, which is one although nothing calls it', async () => {
    // push offset 0x401020; push offset 0x401040 (only a number that looks like an address); call 0x401060; ret
    const code = at(0x100, { 0: [0x55, ...hex('8b ec 68'), ...u32(0x401020), ...hex('e8'), ...u32(0x401060 - 0x40100d), ...hex('5d c3')], 0x20: hex('55 8b ec 33 c0 5d c3'), 0x60: hex('55 8b ec 5d c3') });
    const p = await look(smallExe({ code, moved: [0x401004] }));
    const by = new Map(ofKind(p, 'native-function').map((f) => [f.address, f.id]));
    assert.deepEqual([...by.keys()].sort(), ['0x00401000', '0x00401020', '0x00401060']);
    const link = p.edges.find((e) => e.source === by.get('0x00401000') && e.target === by.get('0x00401020'))!;
    assert.equal(link.details.mechanism, 'address');
  });

  it('has a switch, whose cases are no functions', async () => {
    // cmp eax, 3; jmp [eax*4 + 0x402000]; three cases, each with an end of its own
    const cases = [0x401020, 0x401030, 0x401040];
    const code = at(0x100, { 0: [...hex('55 8b ec 83 f8 03 ff 24 85'), ...u32(0x402000)], 0x20: hex('b8 01 00 00 00 5d c3'), 0x30: hex('b8 02 00 00 00 5d c3'), 0x40: hex('b8 03 00 00 00 5d c3'), 0x80: hex('55 8b ec 5d c3') });
    // The same kind of list right behind it, of functions that something calls through it.
    const p = await look(smallExe({ code, data: [...cases.flatMap(u32), ...new Array(20).fill(0), ...u32(0x401080)], moved: [0x401009, 0x402000, 0x402004, 0x402008, 0x402020] }));
    assert.deepEqual(ofKind(p, 'native-function').map((f) => f.address).sort(), ['0x00401000', '0x00401080']);
  });

  it('isn’t made with Rust because a library in it knows of Rust', () => {
    const exe = (data: string) => { const b = smallExe({ code: at(0x20, { 0: [0xc3] }), data: ascii(data) }); return madeWith(peImage(Pe.open(b)!), b); };
    assert.equal(exe('__gxx_personality_v0\0rust_eh_personality\0__CxxFrameHandler3'), null, 'LLVM’s own list of names');
    assert.equal(exe(`/rustc/${'0123456789'.repeat(4)}/library/core/src/fmt/mod.rs`), 'Rust');
    assert.equal(exe('GCC: (x86_64-posix-seh, Built by MinGW-W64 project) 4.8.3'), 'GCC 4.8.3');
    assert.equal(exe('GCC: (x86_64-posix-seh, Built by MinGW-W64 project) 4.8.3\0NSt3__112basic_stringIcEE'), 'Clang', 'the mark is of MinGW’s start-up code, the types of Clang’s library');
  });

  it('has a library’s code in it only when more than its name is there', () => {
    const inside = (...texts: string[]) => librariesInside(peImage(Pe.open(smallExe({ code: at(0x20, { 0: [0xc3] }), data: texts.flatMap(ascii) }))!)).map((l) => `${l.name} ${l.version ?? ''}`.trim());
    assert.deepEqual(inside('OpenSSL 3.5.5 27 Jan 2026', 'OpenSSL: %s'), [], 'the release it was built with, for printing');
    assert.deepEqual(inside('OpenSSL 3.3.7 9 Jun 2026', '.\\crypto\\modes\\gcm128.c'), ['OpenSSL 3.3.7']);
    assert.deepEqual(inside('Lavf58.45.100'), [], 'a film that FFmpeg made');
    assert.deepEqual(inside('SPLASH: failed to load Tcl/Tk shared libraries!', 'tcl_patchLevel'), []);
    assert.deepEqual(inside(' inflate 1.3.1 Copyright 1995-2024 Mark Adler '), ['zlib 1.3.1']);
    const borrows = (library: string): Image => ({ ...peImage(Pe.open(smallExe({ code: at(0x20, { 0: [0xc3] }), data: ascii('WebView2Loader.dll') }))!), borrowed: [{ library, name: 'CreateCoreWebView2EnvironmentWithOptions' }] });
    assert.deepEqual([librariesInside(borrows('WebView2Loader.dll')).length, librariesInside(borrows('KERNEL32.dll')).length], [0, 1], 'one that’s loaded isn’t inside');
  });
});

describe('where a program’s own code starts', () => {
  /** A program as its calls: for each function, what it does in order. */
  const graph = (does: Record<number, (number | string)[]>): Graph => {
    const starts = Object.keys(does).map(Number);
    const own = (fn: number) => does[fn]!.filter((d): d is number => typeof d === 'number');
    return {
      at: (a) => a, starts, sizes: starts.map(() => 100), hands: new Map(), names: new Map(), truncated: false, calls: new Map(starts.map((fn) => [fn, new Map(own(fn).map((to) => [to, 1]))])),
      borrows: new Map(starts.map((fn) => [fn, new Map(does[fn]!.flatMap((d): [Borrowed, number][] => (typeof d === 'string' ? [[{ library: 'msvcrt.dll', name: d }, 1]] : [])))])),
      inOrder: (fn) => does[fn]!.map((d) => (typeof d === 'string' ? { does: 'borrows', what: { library: 'msvcrt.dll', name: d } } : { does: 'calls', to: d })),
    } as Graph;
  };
  const image = { format: 'pe', isLibrary: false, names: new Map(), borrowed: [] } as unknown as Image;

  it('isn’t the small helper that newer compilers call first', () => {
    const chain = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [10 + i, i < 29 ? [11 + i] : []]));
    // 1 gets things ready: it asks for the arguments, calls a helper (2) and then main (10).
    assert.equal(findMain(image, graph({ 0: [1], 1: ['__wgetmainargs', 2, 10, 'exit'], 2: [3], 3: [], ...chain }), 0, null)?.fn, 10);
    assert.equal(findMain(image, graph({ 0: [1], 1: ['__wgetmainargs', 10, 2, 'exit'], 2: [3], 3: [], ...chain }), 0, null)?.fn, 10);
  });
  it('isn’t MinGW’s own helper either, however small the program is', () => {
    // mov eax, [rip+…]; test eax, eax; je; ret; mov dword [rip+…], 1; jmp
    const helper = hex('8b 05 10 20 00 00 85 c0 74 06 c3 0f 1f 44 00 00 c7 05 00 20 00 00 01 00 00 00 e9 00 00 00 00');
    const area = { name: '.text', from: 0, size: 64, bytes: Uint8Array.from([0, 0, ...helper]), runs: true };
    const does = { 0: [1], 1: ['__wgetmainargs', 2, 40, 'exit'], 2: [], 40: [41], 41: [] };
    assert.equal(findMain({ ...image, areas: [area] } as unknown as Image, graph(does), 0, null)?.fn, 40);
    assert.equal(findMain({ ...image, areas: [{ ...area, bytes: new Uint8Array(64) }] } as unknown as Image, graph(does), 0, null)?.fn, 2, 'any other small function may well be main');
  });
  it('has a name that may carry the size of its arguments', () => {
    assert.equal(findMain({ ...image, names: new Map([[2, 'WinMain@16']]) }, graph({ 0: [1], 1: ['__getmainargs', 2], 2: [] }), 0, null), null, 'the name says it, so nothing has to be worked out');
  });
});

describe('a Linux program', () => {
  it('says which libraries it needs, and which of them each function is from', async () => {
    const p = await look(smallElf({ code: [0xc3], needs: ['libcurl.so.4', 'libz.so.1', 'libc.so.6'], borrows: [{ name: 'curl_easy_init', from: 'libcurl.so.4' }, { name: 'open', from: 'libc.so.6' }, { name: 'inflate' }, { name: '__gmon_start__', weak: true }] }));
    assert.deepEqual(p.target.needs, ['libcurl.so.4', 'libz.so.1', 'libc.so.6']);
    assert.deepEqual(ofKind(p, 'native-import').map((i) => `${i.library}!${i.entryPoint}`).sort(), ['!__gmon_start__', 'libc.so.6!open', 'libcurl.so.4!curl_easy_init', 'libz.so.1!inflate'], 'the one without a release is from the one library without any');
    const real = await look(bytes('tiny-linux/tiny-notes'));
    assert.ok(ofKind(real, 'native-import').filter((i) => i.library === 'libc.so.6').length > 3);
  });

  it('keeps its addresses in a packed list, by which the texts its code names are found', () => {
    // mov rdi, [rip + 0xff9] (0x2000); mov rsi, [rip + 0x109a] (0x20a8); ret
    const code = [...hex('48 8b 3d f9 0f 00 00 48 8b 35 9a 10 00 00 c3')];
    const data = new Array<number>(0x200).fill(0);
    for (const [place, to] of [[0, 0x2100], [0xa8, 0x2120]] as const) for (const [i, b] of u64(to).entries()) data[place + i] = b;
    for (const [i, b] of ascii('/etc/notes.conf').entries()) data[0x100 + i] = b;
    for (const [i, b] of ascii('https://notes.example.com/').entries()) data[0x120 + i] = b;
    // An address, then a bit for each of the 63 places after it: 0x20a8 is 21 places of eight bytes further.
    const image = elfImage(smallElf({ code, data, relr: [0x2000, (1n << 21n) | 1n] }))!;
    assert.deepEqual([...image.points!].map(([a, b]) => [a - 0x100000, b - 0x100000]), [[0x2000, 0x2100], [0x20a8, 0x2120]]);
    const graph = follow(image);
    assert.equal(graph.names.get(graph.at(0x101000))?.size, 2);
  });

  it('or a library of it says what it offers, and a program offers nothing', async () => {
    const offers = [{ name: 'notes_open', at: 0x1000 }, { name: 'notes_close', at: 0x1010 }];
    const code = at(0x40, { 0: [0xc3], 0x10: [0xc3], 0x20: [0xc3] });
    const offered = async (isProgram: boolean) => ofKind(await look(smallElf({ code, offers, isProgram })), 'native-function').filter((f) => f.exported).map((f) => f.name).sort();
    assert.deepEqual([await offered(false), await offered(true)], [['notes_close', 'notes_open'], []]);
  });
});
