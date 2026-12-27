// What a Windows Installer package does besides putting files in their place, as its tables have it.
import type { InstallerAct } from '@rea-studio/schema';
import { longName, windowsPath, type Places } from './msi-places.js';
import type { Rows } from './msi-tables.js';

/** What's in further rows of a table is left out. Nobody could read so much. */
const MOST = 20_000;
const ROOTS: Record<string, string> = { 0: 'HKCR', 1: 'HKCU', 2: 'HKLM', 3: 'HKU' };

/** The most telling ones first. `isForAll`: it's installed for everybody who uses the computer. */
export async function actsIn(tables: Rows, places: Places, isForAll: boolean): Promise<InstallerAct[]> {
  const rows: Rows = async (...wanted) => (await tables(...wanted)).slice(0, MOST);
  const written = remembered((text) => places.written(text));
  const mainOf = (component: string): string => { const path = places.mainOf(component); return path && windowsPath(path); };
  const services = (await rows('ServiceInstall', 'Name', 'Component_', 'Arguments', 'StartType')).map(([name, component, more, start]): InstallerAct => ({ act: 'service', name: written(name!), command: `"${mainOf(component!)}" ${written(more!)}`.replace(/^""/u, '').trim(), isAutomatic: Number(start) <= 2 }));
  // Signs in front of the name say what happens to a variable. With "!" it goes away. "[~]" is what's in it already.
  const added = remembered((value) => places.written(value.replace(/^\[~\];?|;?\[~\]$/gu, '')));
  const variables = (await rows('Environment', 'Name', 'Value')).filter(([name]) => !/^[=+*-]*!/u.test(name!)).map(([name, value]): InstallerAct => ({ act: 'variable', name: name!.replace(/^[=+*-]+/u, ''), value: added(value!) }));
  const types = (await rows('Extension', 'Extension')).map(([type]): InstallerAct => ({ act: 'registers', what: 'file-type', name: `.${type}` }));
  const shortcuts = (await rows('Shortcut', 'Directory_', 'Name', 'Component_', 'Target')).map(([folder, name, component, target]): InstallerAct & { to: string } => ({ act: 'shortcut', at: written(`[${folder}]${longName(name!)}`), to: target!.startsWith('[') ? written(target!) : mainOf(component!) })).filter(({ to }) => to);
  const entries = (await rows('Registry', 'Root', 'Key', 'Name', 'Value'))
    // These only make or remove a key.
    .filter(([, , name, value]) => value || !/^[+*-]$/u.test(name!))
    // A "#" is in front of numbers, and of texts with variables in them.
    .map(([root, key, name, value]): InstallerAct & { key: string } => ({ act: 'registry', key: `${ROOTS[root!] ?? (isForAll ? 'HKLM' : 'HKCU')}\\${written(key!)}`, name: written(name!), value: written(value!.replace(/^#%?/u, '')) }));
  // How programs find each other's parts takes many entries, and says little.
  const isPart = ({ key }: { key: string }) => /\\(?:CLSID|Interface|TypeLib|AppID)\\/iu.test(key);
  return [...services, ...variables, ...await commandsIn(rows, written), ...types, ...shortcuts, ...entries.filter((e) => !isPart(e)), ...entries.filter(isPart)];
}

/** Programs and scripts that it runs. */
async function commandsIn(rows: Rows, written: (text: string) => string): Promise<InstallerAct[]> {
  const conditions = new Map((await rows('InstallExecuteSequence', 'Action', 'Condition')).map(([action, condition]) => [action!, condition!]));
  const timeFor = remembered(timeOf);
  return (await rows('CustomAction', 'Action', 'Type', 'Source', 'Target')).flatMap(([action, type, source, target]): InstallerAct[] => {
    const condition = conditions.get(action!);
    // Some are only for when it goes wrong, and are there to undo what others did.
    const when = condition === undefined || (Number(type) & 0x500) === 0x500 ? null : timeFor(condition);
    if (!when) return [];
    const runs = (command: string): InstallerAct[] => [{ act: 'runs', command: written(command).trim(), when }];
    switch (Number(type) & 63) {
      // A program that only the package itself has, one of its files, a whole command, and a program that another text names.
      case 2: return runs(`${source} ${target}`);
      case 18: return runs(`"[#${source}]" ${target}`);
      case 34: return runs(target!);
      case 50: return runs(`"[${source}]" ${target}`);
      case 37: case 38: return [{ act: 'script', name: action!, text: target!, when }];
      // WiX has a function that runs a command without a window. The command is in a text with the same name as the action.
      case 1: return /^(?:CA|Wix)(?:Quiet|Silent)Exec/u.test(target!) && written(`[${action}]`) !== `[${action}]` ? runs(`[${action}]`) : [];
      default: return [];
    }
  });
}

/** When something with such a condition happens. Null when that's only for repairing what's installed. */
function timeOf(condition: string): 'installing' | 'removing' | null {
  if (/\bnot[\s(]*installed\b/iu.test(condition)) return 'installing';
  // REMOVE says what's going to be removed, and so does a 2 for a part of the package. "<>" means that it isn't.
  const needed = condition.slice(0, 1_000).replace(/\bnot[\s(]*(?:remove\b|[$&][^\s=()]{1,80}\s*=\s*2\b)|\bremove\s*~?<>/giu, '').replace(/"[^"]*"/gu, '');
  if (/\bremove\b|[$&][^\s=()]{1,80}\s*=\s*2\b/iu.test(needed)) return 'removing';
  return /\binstalled\b/iu.test(needed) ? null : 'installing';
}

/** Does the work only once for each text. Tables can have the same one in all of their rows. */
function remembered<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => { if (!known.has(text)) known.set(text, work(text)); return known.get(text)!; };
}
