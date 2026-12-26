// What one part is for, in a sentence, when its name gives it away. It's this site's reading of the name, never a
// finding, and the sentences say so.
import type { StudioNode } from '@rea-studio/schema';
import { permissionMeaning } from './android-words.js';
import { knownPurpose } from './known.js';
import { basename, nodesOf, type ProjectIndex } from './project.js';
import { importPurposes, memberPurpose, PURPOSE, type NamePurpose } from './purposes.js';
import { table } from './tables.js';
import type { Part } from './types.js';

const judged = new WeakMap<ProjectIndex, Map<string, NamePurpose>>();

export function purposeOf(ix: ProjectIndex, n: StudioNode): string | null {
  const kind = ix.project.target.appKind;
  switch (n.kind) {
    case 'native-addon': {
      const what = knownPurpose(basename(n.path));
      return what && `Judging by its name, it’s for ${what}.`;
    }
    case 'android-permission': {
      const m = permissionMeaning(n.name);
      return m && `In plain words: ${m.label}. ${m.reserved ? 'Only apps from the phone’s maker get it.' : m.sensitive ? 'Android asks the user before the app gets it.' : 'Android grants it without asking.'}`;
    }
    case 'external-module': {
      if (kind !== 'electron' && kind !== 'javascript') return null;
      const m = table('node').classifyModule(n.specifier);
      return m && `${m.builtin ? 'It' : 'This package'} ${m.means}.`;
    }
    case 'native-import': {
      if (kind !== 'native') return null;
      // Judged together with the program's other borrowed functions, once.
      const all = judged.get(ix) ?? importPurposes(nodesOf(ix, 'native-import'));
      judged.set(ix, all);
      const p = all.get(n.id);
      return !p || p.purpose === 'other' ? null : p.runtime ? 'Nearly every program has it, whoever wrote it.' : `By its name, it’s one of the functions for ${PURPOSE.get(p.purpose)!.noun}.`;
    }
    case 'native-function': {
      if (!n.package) return null;
      const { classifyGo, isGoLibrary } = table('go');
      if (!isGoLibrary(n.package)) return null;
      const p = classifyGo(n.package, n.name.slice(n.name.indexOf('.') + 1));
      return p.runtime ? 'Every Go program has it, whoever wrote it.' : p.weak ? 'It’s part of Go’s own library.' : `It’s one of the functions of Go’s own library for ${PURPOSE.get(p.purpose)!.noun}.`;
    }
    case 'external-member': {
      if (n.feature !== undefined) { const f = table('androidParts').ANDROID_FEATURES[n.feature]; return f ? `An app calls it when it ${f.does}.` : null; }
      if (kind !== 'dotnet') return null;
      const p = memberPurpose(n);
      return p.purpose === 'other' ? null : p.runtime ? 'Nearly every program has it, whoever wrote it.' : `It’s one of the methods for ${PURPOSE.get(p.purpose)!.noun}${p.sure ? '' : ', judging by its name'}.`;
    }
    case 'package': {
      if (kind !== 'android' || n.path !== '') return null;
      const { libraryKind, LIBRARY_KINDS } = table('androidParts');
      const is = libraryKind(n.name);
      return is === 'plain' ? null : `An app has it when it ${LIBRARY_KINDS[is].does}.`;
    }
    case 'file': {
      const what = kind === 'android' && n.path.startsWith('lib/') ? table('androidParts').nativeFileWords(basename(n.path)) : null;
      return what && `Judging by its name, it’s ${what}.`;
    }
    default:
      return null;
  }
}

/** Whose code a part is, for parts that aren't the app's own. A name can be borrowed too, so it's only what it looks like. */
export function ownerWords(ix: ProjectIndex, p: Part): string | null {
  if (p.owner === null) return null;
  switch (ix.project.target.appKind) {
    case 'android': return `named like ${p.owner}`;
    case 'native': return 'named like code the compiler adds';
    case 'dotnet': return p.owner === 'the compiler' ? 'made by the compiler' : `from ${p.owner}`;
    default: return `from ${p.owner}`;
  }
}
