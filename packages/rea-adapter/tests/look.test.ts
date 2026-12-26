// First looks at compiled programs, held against what REA finds in the same files, and against files made to be hard to read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { toStudioProject } from '../src/index.js';
import { Pages } from '../src/look/arm64.js';
import { className } from '../src/look/classes.js';
import { lookAtProgram } from '../src/look/index.js';
import { readableSymbol } from '../src/look/symbols.js';
import { Flow, newStep, readX86 } from '../src/look/x86.js';

const at = (path: string) => new URL(`../../../../fixtures/${path}`, import.meta.url);
const bytes = (path: string) => new Uint8Array(readFileSync(at(`sample-apps/${path}`)));
const json = (path: string) => JSON.parse(readFileSync(at(`samples/${path}`), 'utf8'));
const look = async (b: Uint8Array) => lookAtProgram(b, { name: 'program', sha256: 'a'.repeat(64) });
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
/** What calls what, by name, whatever the ids. */
const calls = (p: StudioProject, name: (n: StudioNode) => string | null) => {
  const names = new Map(p.nodes.map((n) => [n.id, name(n)]));
  return [...new Set(p.edges.filter((e) => e.relation !== 'contains').flatMap((e) => { const [a, b] = [names.get(e.source), names.get(e.target)]; return a && b && a !== b ? [`${a} ${e.relation} ${b}`] : []; }))].sort();
};

describe('a .NET program', () => {
  const rea = toStudioProject(json('tiny-dotnet.rea-7.2.0.json'), { reaVersion: '7.2.0' });
  /** REA names a class inside another by its last name alone. */
  const name = (n: StudioNode): string | null => {
    switch (n.kind) {
      case 'managed-type': return n.fullName.split('/').at(-1)!;
      case 'managed-method': return `${n.declaringType.split('/').at(-1)}.${n.name}`;
      case 'external-member': return `${n.declaringType}.${n.name}`;
      case 'native-import': return `${n.library}!${n.entryPoint} ${n.managedName} ${n.callingConvention} ${n.charSet}`;
      case 'endpoint': return n.value;
      default: return null;
    }
  };

  it('says of itself what REA says of it', async () => {
    const mine = (await look(bytes('tiny-dotnet/TinyNotes.exe')))!;
    for (const kind of ['managed-type', 'managed-method', 'native-import', 'external-member', 'endpoint'] as const) assert.deepEqual([...new Set(ofKind(mine, kind).map(name))].sort(), [...new Set(ofKind(rea, kind).map(name))].sort(), kind);
    assert.deepEqual(calls(mine, name), calls(rea, name));
    const [a, b] = [ofKind(mine, 'assembly')[0]!, ofKind(rea, 'assembly')[0]!];
    for (const key of ['name', 'version', 'moduleName', 'mvid', 'architecture', 'runtimeVersion', 'ilOnly', 'entryPoint', 'references', 'resources'] as const) assert.deepEqual(a[key], b[key], key);
    assert.deepEqual([mine.target.appKind, mine.target.version, mine.analysis.engine.package, a.framework], ['dotnet', '1.2.3.0', 'rea-for-web', '.NET Framework 4']);
    const save = ofKind(mine, 'external-member').find((m) => m.name === 'WriteAllText')!;
    assert.deepEqual([save.parameterTypes, save.returnType], [['string', 'string'], 'void']);
  });
});

describe('a program made of machine code', () => {
  /** Ghidra leaves out or adds a few pieces of start-up code. The program's own functions are what counts. */
  const OWN = /^(?:save_note|remember_last|sync_notes|w?main|wWinMain)$/u;
  const name = (n: StudioNode): string | null => (n.kind === 'native-function' ? n.name : n.kind === 'native-import' ? n.entryPoint : n.kind === 'endpoint' ? n.value : n.kind === 'storage' ? n.name : null);
  for (const [system, file, fixture, own] of [['Windows', 'tiny-native/tiny-notes.exe', 'tiny-native.rea-7.2.0.json', 5], ['Linux', 'tiny-linux/tiny-notes', 'tiny-linux.rea-7.2.0.json', 4]] as const) {
    it(`for ${system} calls, borrows and names what Ghidra finds`, async () => {
      const rea = toStudioProject(json(fixture), { reaVersion: '7.2.0' });
      const mine = (await look(bytes(file)))!;
      const from = (p: StudioProject) => calls(p, name).filter((c) => OWN.test(c.split(' ')[0]!));
      assert.deepEqual(from(mine), from(rea));
      assert.equal(ofKind(mine, 'native-function').filter((f) => OWN.test(f.name)).length, own);
      const address = (p: StudioProject) => new Map(ofKind(p, 'native-function').filter((f) => OWN.test(f.name)).map((f) => [f.name, Number(f.address)]));
      assert.deepEqual(address(mine), address(rea));
      const missing = ofKind(rea, 'native-import').map((i) => i.entryPoint).filter((i) => !ofKind(mine, 'native-import').some((m) => m.entryPoint === i));
      assert.deepEqual(missing, []);
    });
  }

  it('is read an instruction at a time, as a disassembler reads it', () => {
    const step = newStep();
    const read = (hex: string, is64 = true, address = 0x1000) => { const b = Uint8Array.from(hex.split(' '), (x) => parseInt(x, 16)); readX86(b, 0, b.length, address, is64, step); return { ...step }; };
    // Lengths, against objdump.
    for (const [hex, is64] of [
      ['48 83 ec 28', true], ['66 66 2e 0f 1f 84 00 00 00 00 00', true], ['48 b8 88 77 66 55 44 33 22 11', true], ['c5 fa 10 05 00 01 00 00', true], ['c4 e3 fd 01 c0 d8', true], ['62 f1 7c 48 10 05 00 01 00 00', true], ['8f e8 78 97 d1 20', true],
      ['f7 05 00 00 00 00 01 00 00 00', true], ['f7 d8', true], ['0f ba e0 05', true], ['66 0f 3a 0f c1 08', true], ['64 a1 18 00 00 00', false], ['ff 24 85 00 10 40 00', false], ['c8 10 00 00', false], ['67 8b 47 04', false],
    ] as const) assert.equal(read(hex, is64).length, hex.split(' ').length, hex);
    assert.deepEqual([read('e8 fb 0f 00 00').flow, step.to], [Flow.call, 0x2000]);
    assert.deepEqual([read('74 10').flow, step.to], [Flow.branch, 0x1012]);
    assert.deepEqual([read('ff 15 fa 0f 00 00').flow, step.to], [Flow.callAt, 0x2000]);
    assert.deepEqual([read('48 8d 0d f9 0f 00 00').flow, step.names], [Flow.on, 0x2000]);
    assert.deepEqual([read('ff d0').flow, step.to], [Flow.callAt, -1]);
    assert.deepEqual([read('68 00 20 40 00', false).number, read('c3').flow], [0x402000, Flow.ends]);
    // What isn't an instruction, and what stops in the middle of one.
    for (const hex of ['06', '0f 04', 'e8 00 00', '66 66 66 66 66 66 66 66 66 66 66 66 66 66 66 66 90']) assert.equal(read(hex).length, 0, hex);
  });

  it('for ARM is read the same way', () => {
    const [step, pages] = [newStep(), new Pages()];
    const read = (word: number, address: number) => { const v = new DataView(new ArrayBuffer(4)); v.setUint32(0, word, true); pages.read(v, 0, address, step); return { ...step }; };
    assert.deepEqual([read(0x94000400, 0x1000).flow, step.to], [Flow.call, 0x2000]); // bl
    assert.deepEqual([read(0x17ffffff, 0x1000).flow, step.to], [Flow.jump, 0xffc]); // b, backwards
    assert.deepEqual([read(0x54000040, 0x1000).flow, step.to], [Flow.branch, 0x1008]); // b.eq
    read(0x90000010, 0x1234); // adrp x16, this page
    assert.equal(read(0x91008210, 0x1238).names, 0x1020); // add x16, x16, #0x20
    read(0x90000010, 0x1234);
    assert.equal(read(0xf9401211, 0x1238).names, 0x1020); // ldr x17, [x16, #0x20]
    assert.deepEqual([read(0xd61f0220, 0x123c).flow, step.to], [Flow.jumpAt, 0x1020]); // br x17
    assert.equal(read(0xd65f03c0, 0x1240).flow, Flow.ends); // ret
  });

  it('gives its functions readable names', () => {
    for (const [packed, written] of [
      ['_ZN5Notes4saveERKSs', 'Notes::save'], ['_ZNK4core3fmt9Formatter9write_str17h0123456789abcdefE', 'core::fmt::Formatter::write_str'], ['_Z9save_noteiPKc', 'save_note'], ['_ZNSt6vectorIiSaIiEE9push_backERKi', 'std::vector::push_back'],
      ['_ZN12_GLOBAL__N_14FileC2Ev', 'File::File'], ['?save@Notes@@QEAAXXZ', 'Notes::save'], ['??1Store@@UEAA@XZ', 'Store::~Store'], ['$s5Notes5StoreC4saveyyF', 'Notes.Store.save'],
      ['??8DeviceDescription@media@notes@@QEBA_NAEBU012@@Z', 'notes::media::DeviceDescription::operator=='], ['??4Store@@QEAAAEAV0@AEBV0@@Z', 'Store::operator='], ['??2@YAPEAX_K@Z', 'operator new'], ['??_7Store@@6B@', 'Store::(table of functions)'], ['??_ZStore@@', '??_ZStore@@'],
      ['??0?$vector@UFrame@notes@@V?$allocator@UFrame@notes@@@std@@@std@@QEAA@XZ', 'std::vector::vector'], ['?push@?$list@UFrame@notes@@@std@@QEAAXXZ', 'std::list::push'], ['save_note', 'save_note'], ['_ZN99999x', '_ZN99999x'], ['?', '?'],
    ] as const) assert.equal(readableSymbol(packed), written);
    for (const [packed, written] of [['CNotepad@@', 'CNotepad'], ['Inner@Outer@app@@', 'app::Outer::Inner'], ['?$vector@V?$basic_string@DU?$char_traits@D@std@@V?$allocator@D@2@@std@@V?$allocator@H@2@@std@@', 'std::vector'], ['?$Array@H$0BA@@@', 'Array'], ['<lambda>@?1??go@@@@', null], ['?$?$?$', null]] as const) assert.equal(className(packed), written);
  });
});

describe('a file that lies about itself', () => {
  const samples = ['tiny-dotnet/TinyNotes.exe', 'tiny-native/tiny-notes.exe', 'tiny-linux/tiny-notes'];
  /** The same numbers every time, so a failure can be found again. */
  const dice = (seed: number) => () => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed; };
  const ODD = [0, 1, 0x7f, 0x80, 0xff];

  for (const sample of samples) it(`${sample} with bytes changed is read or given up, and never takes the page with it`, async () => {
    const good = bytes(sample);
    const random = dice(sample.length);
    let read = 0;
    const from = performance.now();
    for (let i = 0; i < 400; i++) {
      const b = good.slice(0, i % 7 === 0 ? random() % good.length : good.length);
      // Headers and tables, where a wrong number leads furthest.
      for (let n = 0; n < 1 + (i % 9); n++) b[random() % Math.min(b.length, i % 2 ? 1_024 : b.length)] = ODD[random() % ODD.length]!;
      const p = await look(b).catch((e: unknown) => { assert.ok(e instanceof RangeError || (e as Error).message.length > 0); return null; });
      if (!p) continue;
      read++;
      const ids = new Set(p.nodes.map((n) => n.id));
      assert.equal(ids.size, p.nodes.length, 'every id once');
      assert.ok(p.edges.every((e) => ids.has(e.source) && ids.has(e.target)), 'no loose ends');
    }
    assert.ok(read > 50, `${read} read`);
    assert.ok(performance.now() - from < 60_000);
  });

  it('or that isn’t a program is no map', async () => {
    for (const b of [new Uint8Array(), Uint8Array.of(0x4d, 0x5a), new Uint8Array(500).fill(0x4d), new TextEncoder().encode('MZ'.repeat(400)), Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, ...new Array(200).fill(255)]), Uint8Array.from([0xcf, 0xfa, 0xed, 0xfe, ...new Array(200).fill(255)])]) assert.equal(await look(b).catch(() => null), null);
  });
});
