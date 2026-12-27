// The rest of the folder that a desktop app came in: the program that runs its code, the native add-ons next to it, and
// everything else that was shipped. Only what these files say of themselves is read, never their code.
import type { NativeAddonNode, StudioProject } from '@rea-studio/schema';
import { contentsOf } from './contents.js';
import type { ListedFiles } from './excerpts.js';
import { borrowsOf, detailsOf, electronBy, electronIn } from './look/borrows.js';
import type { Source } from './look/zip.js';
import { FIRST_LOOK } from './reader.js';

export interface Around {
  /** Every file outside the app's own code, by its place in the folder. */
  list: readonly { path: string; bytes: number }[];
  /** Native add-ons among them, to be read. */
  addons: readonly { path: string; source: Source }[];
  /** The programs that may be the one with Electron in it, or the library that has it. Its own text says which it is. */
  engines: readonly { path: string; source: Source }[];
  /** Where getting at the program itself would take too long: the file that it starts its JavaScript engine from, and which program that is most likely. */
  snapshot?: { source: Source; path: string } | null;
  /** A Mac app's Info.plist. */
  info?: Source | null;
  /** How many files aren't listed because of their names, and whether there were more than a list holds. */
  hushed?: number;
  isCut?: boolean;
}

/** What the lists of files leave out, for the project. */
export const unlistedIn = (hushed: number, isCut = false): Pick<StudioProject, 'unlisted'> => (hushed || isCut ? { unlisted: { ...(hushed ? { hushed } : {}), ...(isCut ? { isCut: true as const } : {}) } } : {});
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
/** All of them at once: `&amp;lt;` is `&lt;`, and nothing more. */
const decoded = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/giu, (all, tens?: string, hex?: string, name?: string) => { const n = tens ? Number(tens) : hex ? parseInt(hex, 16) : 0; return name ? ENTITIES[name] ?? all : n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all; });

/** What people call the app and which release it is, from the program they start. For apps whose code keeps quiet about it. */
async function namedBy(info: Source | null | undefined, engine: Source | null): Promise<{ name?: string | undefined; version?: string | undefined }> {
  const line = (v: string | undefined) => { const s = v?.replace(/\s+/gu, ' ').trim(); return s && s.length <= 100 && !/^electron$/iu.test(s) ? s : undefined; };
  if (info && info.size < 1_000_000) {
    const text = new TextDecoder().decode(await info.read(0, info.size));
    const value = (key: string) => line(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`, 'u').exec(text)?.[1]?.replace(/[^]+/u, decoded));
    return { name: value('CFBundleDisplayName') ?? value('CFBundleName'), version: value('CFBundleShortVersionString') };
  }
  const said = engine ? await detailsOf(engine) : {};
  // Electron as it comes says which Electron it is, and nothing about the app.
  if (/^electron$/iu.test(said['ProductName'] ?? '')) return {};
  // Windows wants four numbers, and most releases have three.
  return { name: line(said['ProductName']), version: line(said['ProductVersion'] ?? said['FileVersion'])?.replace(/^(\d+\.\d+\.\d+)\.0$/u, '$1') };
}

/** How much machine code is looked into. */
const MOST = { files: 100, total: 1024 * 1024 * 1024 };

/** With what its native add-ons borrow from the system, and with what's around it. */
export async function withMachineCode(project: StudioProject, files: ListedFiles, around: Around | null, hushed = 0): Promise<StudioProject> {
  const nodes = [...project.nodes];
  // Outside of the app's own code, so their paths lead out of it.
  const outside = (around?.addons ?? []).slice(0, MOST.files).map(({ path, source }): { node: NativeAddonNode; source: Source } => ({
    node: {
      id: `addon:../${path}`, kind: 'native-addon', label: `../${path}`, path: `../${path}`, bytes: source.size,
      evidence: [{ state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: FIRST_LOOK, location: { kind: 'artifact-path', file: `../${path}` }, limitations: [] }],
      origin: { source: 'studio-heuristic', heuristic: FIRST_LOOK, basis: 'It’s in the folder that the app came in.' },
    }, source,
  }));
  let [read, left] = [0, MOST.total];
  const withBorrows = async <N extends NativeAddonNode>(node: N, source: Source | null): Promise<N> => {
    if (!source || read >= MOST.files || source.size > left) return node;
    read++;
    left -= source.size;
    return { ...node, ...await borrowsOf(source).catch(() => null) };
  };
  for (const [i, n] of nodes.entries()) if (n.kind === 'native-addon') nodes[i] = await withBorrows(n, files.source?.(n.path) ?? null);
  for (const { node, source } of outside) nodes.push(await withBorrows(node, source));
  let [runsOn, engine]: [NonNullable<StudioProject['target']['runsOn']> | null, Source | null] = [null, null];
  for (const { path, source } of around?.engines ?? []) { const found = await electronIn(source).catch(() => null); if (found) { [runsOn, engine] = [{ ...found, path }, source]; break; } }
  if (!runsOn && around?.snapshot) { const found = await electronBy(around.snapshot.source).catch(() => null); if (found) runsOn = { ...found, path: around.snapshot.path }; }
  const named: Awaited<ReturnType<typeof namedBy>> = around ? await namedBy(around.info, engine).catch(() => ({})) : {};
  const { target } = project;
  const about = named.name && !target.about?.productName && named.name.toLowerCase() !== target.name.toLowerCase() ? { ...target.about, productName: named.name } : target.about;
  // What was looked for says so too, or the page would list native add-ons and say that none were found.
  const addons = nodes.filter((n) => n.kind === 'native-addon').length;
  const findings = project.findings.map((f) => (f.category === 'native-addons' && addons > 0 ? { ...f, status: 'found' as const, count: addons, notes: f.status === 'found' ? f.notes : [] } : f));
  return {
    ...project, nodes, findings, target: { ...target, version: target.version ?? named.version ?? null, ...(about ? { about } : {}), ...(runsOn ? { runsOn } : {}) },
    ...(around?.list.length ? { around: contentsOf(around.list, (path) => path === runsOn?.path || outside.some((o) => o.node.path === `../${path}`)) } : {}),
    ...unlistedIn(hushed + (around?.hushed ?? 0), around?.isCut),
  };
}
