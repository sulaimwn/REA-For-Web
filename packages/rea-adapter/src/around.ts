// The rest of the folder that a desktop app came in: the program that runs its code, the native add-ons next to it, and
// everything else that was shipped. Only what these files say of themselves is read, never their code.
import type { NativeAddonNode, StudioProject } from '@rea-studio/schema';
import { contentsOf } from './contents.js';
import type { ListedFiles } from './excerpts.js';
import { borrowedBy, detailsOf, electronIn } from './look/borrows.js';
import { printOfBytes } from './print.js';
import type { Source } from './look/zip.js';
import { FIRST_LOOK } from './reader.js';

export interface Around {
  /** Every file outside the app's own code, by its place in the folder. */
  list: readonly { path: string; bytes: number }[];
  /** Native add-ons among them, to be read. */
  addons: readonly { path: string; source: Source }[];
  /** The program that runs the app's code, or the library that has Electron in it. */
  engine: Source | null;
  /** A Mac app's Info.plist. */
  info?: Source | null;
}

/** What people call the app and which release it is, from the program they start. For apps whose code keeps quiet about it. */
async function namedBy({ engine, info }: Around): Promise<{ name?: string | undefined; version?: string | undefined }> {
  const line = (v: string | undefined) => { const s = v?.replace(/\s+/gu, ' ').trim(); return s && s.length <= 100 && !/^electron$/iu.test(s) ? s : undefined; };
  if (info && info.size < 1_000_000) {
    const text = new TextDecoder().decode(await info.read(0, info.size));
    const value = (key: string) => line(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`, 'u').exec(text)?.[1]);
    return { name: value('CFBundleDisplayName') ?? value('CFBundleName'), version: value('CFBundleShortVersionString') };
  }
  const said = engine ? await detailsOf(engine) : {};
  // Windows wants four numbers, and most releases have three.
  return { name: line(said['ProductName']), version: line(said['ProductVersion'] ?? said['FileVersion'])?.replace(/^(\d+\.\d+\.\d+)\.0$/u, '$1') };
}

/** How much machine code is looked into. */
const MOST = { files: 100, bytes: 96 * 1024 * 1024, total: 320 * 1024 * 1024 };

/** With what its native add-ons borrow from the system, and with what's around it. */
export async function withMachineCode(project: StudioProject, files: ListedFiles, around: Around | null): Promise<StudioProject> {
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
    if (!source || read >= MOST.files || source.size > MOST.bytes || source.size > left) return node;
    read++;
    left -= source.size;
    const bytes = await source.read(0, source.size);
    const borrows = borrowedBy(bytes);
    return borrows ? { ...node, borrows, print: printOfBytes(bytes) } : node;
  };
  for (const [i, n] of nodes.entries()) if (n.kind === 'native-addon') nodes[i] = await withBorrows(n, files.source?.(n.path) ?? null);
  for (const { node, source } of outside) nodes.push(await withBorrows(node, source));
  const [runsOn, named] = around ? await Promise.all([around.engine && electronIn(around.engine).catch(() => null), namedBy(around).catch(() => ({} as Awaited<ReturnType<typeof namedBy>>))]) : [null, {}];
  const { target } = project;
  const about = named.name && !target.about?.productName && named.name.toLowerCase() !== target.name.toLowerCase() ? { ...target.about, productName: named.name } : target.about;
  // What was looked for says so too, or the page would list native add-ons and say that none were found.
  const addons = nodes.filter((n) => n.kind === 'native-addon').length;
  const findings = project.findings.map((f) => (f.category === 'native-addons' && addons > 0 ? { ...f, status: 'found' as const, count: addons, notes: f.status === 'found' ? f.notes : [] } : f));
  return {
    ...project, nodes, findings, target: { ...target, version: target.version ?? named.version ?? null, ...(about ? { about } : {}), ...(runsOn ? { runsOn } : {}) },
    ...(around?.list.length ? { around: contentsOf(around.list, (path) => outside.some((o) => o.node.path === `../${path}`)) } : {}),
  };
}
