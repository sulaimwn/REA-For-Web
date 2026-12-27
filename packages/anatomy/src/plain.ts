// What one part is for, in a sentence, when its name gives it away. It's this site's reading of the name, never a
// finding, and the sentences say so.
import type { StudioNode } from '@rea-studio/schema';
import { actionMeaning, eventMeaning, permissionMeaning } from './android-words.js';
import { knownPurpose } from './known.js';
import { abilitiesText } from './machine.js';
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
      return [what && `Judging by its name, it’s for ${what}.`, abilitiesText(n), ix.reader === 'this site' && !n.borrows && 'What it borrows from the system wasn’t read.'].filter(Boolean).join(' ') || null;
    }
    case 'file': return abilitiesText(n);
    case 'android-permission': {
      const m = permissionMeaning(n.name);
      return m && `In plain words: ${m.label}. ${m.reserved ? 'Only apps from the phone’s maker get it.' : m.sensitive ? 'Android asks the user before the app gets it.' : 'Android grants it without asking.'}`;
    }
    case 'browser-permission': {
      if (kind !== 'extension') return null;
      if (n.isHost) { const { name, isAll } = table('extension').siteOf(n.name); return isAll ? 'It’s a pattern that fits every website.' : `It fits ${name}${/^\w+:\/\/\*\.|^\*:\/\/\*\./u.test(n.name) ? ' and all addresses that end in it' : ''}.`; }
      const m = table('extension').permissionMeaning(n.name);
      return m && `${m.allows}.${n.isOptional ? ' The extension asks for that later, if at all.' : ''}`;
    }
    case 'external-module': {
      if (n.specifier.startsWith('program:') && kind !== 'extension') return 'Its code starts this program. What the program does then, this map can’t say.';
      if (kind !== 'electron' && kind !== 'javascript' && kind !== 'editor-extension') return null;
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
      if (n.feature === 'events' && kind === 'editor-extension') { const when = table('editor').eventWords(n.name); return `The editor tells the extension${when ? ` when ${when}` : ' about it'}. Its code asked for that.`; }
      if (n.feature === 'events' && kind === 'npm-package') {
        const { isInstall, stepWords } = table('npm');
        return isInstall(n.name) ? `npm runs this ${stepWords(n.name)}. Since version 12 it does so only once that’s allowed.` : n.name === 'load' ? 'What runs as soon as other code asks for the package.' : n.name.startsWith('run:') ? 'Somebody can type this once the package is installed.' : 'Code that loads the package can call this.';
      }
      if (n.feature === 'events' && kind === 'extension') { const when = table('extension').eventWords(n.name); return `The browser tells the extension${when ? ` when ${when}` : ' about it'}. Its code asked for that.`; }
      if (n.feature === 'events') { const when = eventMeaning(n.name); return `An announcement of Android’s or of another app’s${when ? `, for when ${when}` : ''}. The app starts to listen for it while it runs.`; }
      if (n.feature === 'handoffs') { const what = actionMeaning(n.name); return `A request to any app that can do it${what ? `: to ${what}` : ''}. Android picks the app, or asks the person which one.`; }
      if (n.feature !== undefined) {
        const { ANDROID_FEATURES, REFUSED_WITHOUT } = table('androidParts');
        const f = ANDROID_FEATURES[n.feature];
        if (!f) return null;
        const uses = ix.incoming.get(n.id) ?? [];
        const isAsked = nodesOf(ix, 'android-permission').some((p) => f.needs?.includes(p.name));
        if (uses.length && uses.every((e) => e.relation === 'references')) return `It’s where the phone keeps them. The code names it, and wasn’t seen reading it.${isAsked ? '' : ' Without a permission, an app can only hand such an address to another one, such as the calendar’s own.'}`;
        return `An app calls it when it ${f.does}.${!isAsked && REFUSED_WITHOUT.has(n.feature) ? ' This one doesn’t ask for the permission that takes, so Android refuses it. Such code often came along with a library.' : ''}`;
      }
      if (kind !== 'dotnet') return null;
      const p = memberPurpose(n);
      return p.purpose === 'other' ? null : p.runtime ? 'Nearly every program has it, whoever wrote it.' : `It’s one of the methods for ${PURPOSE.get(p.purpose)!.noun}${p.sure ? '' : ', judging by its name'}.`;
    }
    case 'package': {
      if (kind !== 'android' || n.path !== '') return null;
      const { libraryKind, LIBRARY_KINDS } = table('androidParts');
      const is = libraryKind(n.name);
      return is === 'plain' ? null : is === 'tracking' ? 'It’s a tracker: an app has it when it measures how it’s used.' : `An app has it when it ${LIBRARY_KINDS[is].does}.`;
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
