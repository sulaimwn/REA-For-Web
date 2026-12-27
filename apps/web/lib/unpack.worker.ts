// Unpacks in a thread of its own, so the page stays quick. Whatever goes wrong with a file ends here with it.
import { openPackage, isAppCode, isExtension, mainProgram, outermost, Unreadable, type Source, type Unpacked } from '@rea-studio/rea-adapter/unpack';
import type { Asked, Told } from './unpack';

const tell = (told: Told) => { (globalThis as unknown as { postMessage(told: Told): void }).postMessage(told); };
const words = (e: unknown): string => (e instanceof Unreadable ? e.message : e instanceof DOMException ? 'This file can’t be read any more. It may have been moved or changed since you picked it.' : 'Your browser couldn’t unpack this. Unpack it yourself, then drop the folder here.');
/** Files whose size only unpacking tells are measured, up to this much, and until this much came out. A small file can hold far more than it seems to, and have it under thousands of names. */
const MEASURED = { packed: 150_000_000, unpacked: 1_000_000_000 };

let opened: { file: File; source: Source; found: Unpacked } | null = null;

async function open(file: File): Promise<void> {
  const source: Source = { size: file.size, read: async (at: number, bytes: number) => new Uint8Array(await file.slice(at, at + Math.max(0, bytes)).arrayBuffer()) };
  const found = await openPackage(source, file.name, (share) => tell({ share }));
  if (!found) { tell({ listed: null }); return; }
  opened = { file, source, found };
  const { archive, kind, root, about, installing } = found;
  const unknown = archive.files.filter((f) => f.size === null);
  const sizes = new Map<unknown, number>();
  if (unknown.reduce((n, f) => n + (f.packed ?? 0), 0) <= MEASURED.packed) for (let i = 0, all = 0; i < unknown.length && all < MEASURED.unpacked; i++) { const { length } = await archive.read(unknown[i]!); sizes.set(unknown[i]!, length); all += length; }
  const main = archive.files.some((f) => isAppCode(f.path)) || await isExtension(found) ? null : await mainProgram(found, file.name);
  tell({ listed: { kind, root, installing, about: { name: about.name, version: about.version }, isSolid: archive.isSolid, main: main?.path ?? null, files: archive.files.map((f) => [f.path, f.size ?? sizes.get(f) ?? f.packed ?? 0, f.changed]) } });
}

async function take(id: number, index: number): Promise<void> {
  const { file, source, found: { archive } } = opened!;
  const wanted = archive.files[index]!;
  const how = { type: 'application/octet-stream', lastModified: wanted.changed || file.lastModified };
  const name = wanted.path.split('/').at(-1)!;
  // One that lies in the picked file as it is needs no copy. In an archive that came out of another one, it doesn't.
  const place = await archive.place?.(wanted);
  const from = place ? outermost(place.source, place.at) : null;
  const body = place && from?.source === source ? file.slice(from.at, from.at + place.bytes) : await archive.read(wanted, (share) => tell({ id, share })) as Uint8Array<ArrayBuffer>;
  tell({ id, file: new File([body], name, how) });
}

// One after the other: two at once would need twice the memory, and be no faster.
let last: Promise<void> = Promise.resolve();
globalThis.addEventListener('message', ({ data }: MessageEvent<Asked>) => {
  last = last.then(() => ('open' in data ? open(data.open) : take(data.id, data.take))).catch((e: unknown) => tell({ ...('id' in data ? { id: data.id } : {}), stuck: words(e) }));
});
tell({ ready: true });
