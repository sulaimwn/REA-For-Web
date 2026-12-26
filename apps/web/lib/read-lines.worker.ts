// Looks up what changed in a file of two versions of an app, in a thread of its own: reading the source map of a big app
// takes a second, and the page has to stay quick.
import { changesIn } from '@rea-studio/anatomy/laid';
import type { TextAt } from '@rea-studio/anatomy/compare';
import { asarFiles, sourcesIn, type AppFiles } from '@rea-studio/rea-adapter/code';
import type { Asked, Told } from './read-lines';

const tell = (told: Told) => { (globalThis as unknown as { postMessage(told: Told): void }).postMessage(told); };

/** One version of the app, with the source maps that were read already. */
class Texts {
  private readonly files: Promise<AppFiles>;
  private readonly maps = new Map<string, Promise<Map<string, string>>>();
  constructor(app: File) {
    this.files = asarFiles(async (at, bytes) => (at + bytes > app.size ? null : new Uint8Array(await app.slice(at, at + bytes).arrayBuffer())));
  }
  private async original(map: string): Promise<Map<string, string>> {
    return new Map((await sourcesIn(map, await this.files)).flatMap(({ file, text }) => (text === null ? [] : [[file, text] as const])));
  }
  /** Empty for a file that this version doesn't have. */
  async of(at: TextAt | null): Promise<string> {
    if (!at) return '';
    let text: string | null | undefined;
    if (at.map === undefined) text = await (await this.files).read(at.file);
    else {
      let map = this.maps.get(at.map);
      if (!map) this.maps.set(at.map, map = this.original(at.map));
      text = (await map).get(at.file);
    }
    if (text === null || text === undefined) throw new Error('not there');
    return text;
  }
}

tell({ ready: true });
let apps: { before: Texts; after: Texts } | null = null;
globalThis.addEventListener('message', ({ data }: MessageEvent<Asked>) => {
  if ('apps' in data) { apps = { before: new Texts(data.apps[0]), after: new Texts(data.apps[1]) }; return; }
  const { id, before, after } = data;
  void Promise.all([apps!.before.of(before), apps!.after.of(after)])
    .then(([a, b]) => tell({ id, found: changesIn((after ?? before)!.file, a, b) ?? 'packed' }))
    .catch(() => tell({ id, found: null }));
});
