// What a Windows Installer package does besides putting files in their place, as its tables have it.
import type { InstallerAct } from '@rea-studio/schema';
import { longName, windowsPath, type Places } from './msi-places.js';
import type { Rows } from './msi-tables.js';

/** What's in further rows of a table is left out. Nobody could read so much. */
const MOST = 20_000;
const ROOTS: Record<string, string> = { 0: 'HKCR', 1: 'HKCU', 2: 'HKLM', 3: 'HKU' };

/** Whether something is so. Null when that depends on the computer, or on whoever installs it. */
type Answer = boolean | null;
/** `isChoice`: only for whoever ticks a box. */
interface Time { when: 'installing' | 'removing'; isChoice: boolean }
type TimeFor = (condition: string) => Time | null;

/** The most telling ones first. `isForAll`: it's installed for everybody who uses the computer. `scriptIn`: a script that only the package has, by its name there. */
export async function actsIn(tables: Rows, places: Places, isForAll: boolean, scriptIn: (name: string) => Promise<string>): Promise<InstallerAct[]> {
  const rows: Rows = async (...wanted) => (await tables(...wanted)).slice(0, MOST);
  const written = remembered((text) => places.written(text));
  const mainOf = (component: string): string => { const path = places.mainOf(component); return path && windowsPath(path); };
  // A box in one of its windows stands for a text, which is empty when it isn't ticked.
  const boxes = (await rows('Control', 'Type', 'Property')).filter(([type, name]) => name && /^checkbox$/iu.test(type!)).map(([, name]) => [name!, ''] as const);
  const unticked = new Map([...INSTALLING, ...boxes]);
  const timeFor: TimeFor = remembered((condition) => timeOf(condition, boxes.length ? unticked : null));
  const isThere = await partsIn(tables, timeFor);
  /** What comes with a part of the package: nothing where that part is never installed. */
  const by = (component: string, act: InstallerAct): InstallerAct[] => { const is = isThere(component); return is === false ? [] : [is ? act : { ...act, isChoice: true }]; };

  const services = (await rows('ServiceInstall', 'Name', 'Component_', 'Arguments', 'StartType')).flatMap(([name, component, more, start]) => by(component!, { act: 'service', name: written(name!), command: `"${mainOf(component!)}" ${written(more!)}`.replace(/^""/u, '').trim(), isAutomatic: Number(start) <= 2 }));
  // Signs in front of the name say what happens to a variable. With "!" it goes away. "[~]" is what's in it already.
  const added = remembered((value) => places.written(value.replace(/^\[~\];?|;?\[~\]$/gu, '')));
  const variables = (await rows('Environment', 'Name', 'Value', 'Component_')).filter(([name]) => !/^[=+*-]*!/u.test(name!)).flatMap(([name, value, component]) => by(component!, { act: 'variable', name: name!.replace(/^[=+*-]+/u, ''), value: added(value!) }));
  const types = (await rows('Extension', 'Extension', 'Component_')).flatMap(([type, component]) => by(component!, { act: 'registers', what: 'file-type', name: `.${type}` }));
  const shortcuts = (await rows('Shortcut', 'Directory_', 'Name', 'Component_', 'Target')).flatMap(([folder, name, component, target]) => { const to = target!.startsWith('[') ? written(target!) : mainOf(component!); return to ? by(component!, { act: 'shortcut', at: written(`[${folder}]${longName(name!)}`), to }) : []; });
  const entries = (await rows('Registry', 'Root', 'Key', 'Name', 'Value', 'Component_'))
    // These only make or remove a key.
    .filter(([, , name, value]) => value || !/^[+*-]$/u.test(name!))
    // A "#" is in front of numbers, and of texts with variables in them.
    .flatMap(([root, key, name, value, component]) => by(component!, { act: 'registry', key: `${ROOTS[root!] ?? (isForAll ? 'HKLM' : 'HKCU')}\\${written(key!)}`, name: written(name!), value: written(value!.replace(/^#%?/u, '')) }));
  // How programs find each other's parts takes many entries, and says little.
  const isPart = (a: InstallerAct) => a.act === 'registry' && /\\(?:CLSID|Interface|TypeLib|AppID)\\/iu.test(a.key);
  return [...services, ...variables, ...await commandsIn(rows, written, timeFor, scriptIn), ...types, ...shortcuts, ...entries.filter((e) => !isPart(e)), ...entries.filter(isPart)];
}

/** Whether a component is installed. People choose from features, and components belong to those. */
async function partsIn(rows: Rows, timeFor: TimeFor): Promise<(component: string) => Answer> {
  // Features have levels. The usual ones are those up to this one, and one with 0 isn't even offered.
  const usual = Number((await rows('Property', 'Property', 'Value')).find(([name]) => name === 'INSTALLLEVEL')?.[1]) || 1;
  // The level of some is another one on some computers.
  const varied = new Set((await rows('Condition', 'Feature_')).map(([feature]) => feature!));
  const features = new Map((await rows('Feature', 'Feature', 'Feature_Parent', 'Level')).map(([key, outer, level]) => [key!, { outer: outer!, level: Number(level) }]));
  // One that's in another one can't be there without it. No more than 16 are in each other.
  const isOn = remembered((key): Answer => { let is: Answer = true; for (let n = 0; n < 16; n++) { const f = features.get(key); if (!f) break; if (!varied.has(key)) is = and(is, f.level === 0 ? false : f.level > usual ? null : true); key = f.outer; } return is; });
  const known = new Map<string, Answer>();
  for (const [feature, component] of await rows('FeatureComponents', 'Feature_', 'Component_')) known.set(component!, or(known.get(component!) ?? (known.has(component!) ? null : false), isOn(feature!)));
  const conditions = new Map((await rows('Component', 'Component', 'Condition')).map(([key, condition]) => [key!, condition!]));
  return (component) => { const [is, time] = [known.get(component), timeFor(conditions.get(component) ?? '')]; return and(is === undefined ? true : is, time?.when !== 'installing' ? false : time.isChoice ? null : true); };
}

/** Programs and scripts that it runs. */
async function commandsIn(rows: Rows, written: (text: string) => string, timeFor: TimeFor, scriptIn: (name: string) => Promise<string>): Promise<InstallerAct[]> {
  const conditions = new Map((await rows('InstallExecuteSequence', 'Action', 'Condition')).map(([action, condition]) => [action!, condition!]));
  const [acts, scripts]: [InstallerAct[], Set<string>] = [[], new Set()];
  for (const [action, type, source, target] of await rows('CustomAction', 'Action', 'Type', 'Source', 'Target')) {
    const condition = conditions.get(action!);
    // Some are only for when it goes wrong, and are there to undo what others did.
    const time = condition === undefined || (Number(type) & 0x500) === 0x500 ? null : timeFor(condition);
    if (!time) continue;
    const { when, isChoice } = time;
    const put = (act: InstallerAct) => { acts.push(isChoice ? { ...act, isChoice } : act); };
    const runs = (command: string) => put({ act: 'runs', command: written(command).trim(), when });
    // Windows runs an action with the rights of whoever installs the package, unless it says otherwise.
    const whose = (Number(type) & 0x800) === 0 ? { asUser: true as const } : {};
    switch (Number(type) & 63) {
      // A program that only the package itself has, one of its files, a whole command, and a program that another text names.
      case 2: runs(`${source} ${target}`); break;
      case 18: runs(`"[#${source}]" ${target}`); break;
      case 34: runs(target!); break;
      case 50: runs(`"[${source}]" ${target}`); break;
      case 37: case 38: put({ act: 'script', name: action!, text: target!, when, ...whose }); break;
      // A script that only the package has. Each of its functions can be an action of its own.
      case 5: case 6: {
        const id = `${when} ${isChoice} ${whose.asUser} ${source}`;
        if (scripts.has(id) || scripts.size >= 50) break;
        scripts.add(id);
        const text = await scriptIn(source!);
        if (text) put({ act: 'script', name: source!, text, when, ...whose });
        break;
      }
      // WiX has a function that runs a command without a window. The command is in a text with the same name as the action.
      case 1: if (/^(?:CA|Wix)(?:Quiet|Silent)Exec/u.test(target!) && written(`[${action}]`) !== `[${action}]`) runs(`[${action}]`); break;
    }
  }
  return acts;
}

const not = (a: Answer): Answer => (a === null ? null : !a);
const and = (a: Answer, b: Answer): Answer => (a === false || b === false ? false : a === null || b === null ? null : true);
const or = (a: Answer, b: Answer): Answer => not(and(not(a), not(b)));
const alike = (a: Answer, b: Answer): Answer => (a === null || b === null ? null : a === b);
/** What joins two conditions, the loosest one first. */
const JOINTS: readonly (readonly [string, (a: Answer, b: Answer) => Answer])[] = [['IMP', (a, b) => or(not(a), b)], ['EQV', alike], ['XOR', (a, b) => not(alike(a, b))], ['OR', or], ['AND', and]];

/** What a part of the package is about to become, when it isn't known whether it was chosen: anything but 2, which is that it goes away. */
const NEW = 'new';
/** What conditions can ask for. "$" and "&" in front of a part say what's to become of it, and "?" and "!" what it is: 2 when it isn't there, and 3 when it is. */
const INSTALLING: ReadonlyMap<string, string> = new Map([['Installed', ''], ['REMOVE', ''], ['REINSTALL', ''], ['PATCH', ''], ['RESUME', ''], ['UPGRADINGPRODUCTCODE', ''], ['$', NEW], ['&', NEW], ['?', '2'], ['!', '2']]);
const REMOVING: ReadonlyMap<string, string> = new Map([['Installed', '1'], ['REMOVE', 'ALL'], ['REINSTALL', ''], ['PATCH', ''], ['RESUME', ''], ['$', '2'], ['&', '2'], ['?', '3'], ['!', '3']]);

/** When something with such a condition happens. Null when that's never, or only for repairing what's installed. `unticked`: what's known when no box is ticked. */
function timeOf(condition: string, unticked: ReadonlyMap<string, string> | null): Time | null {
  if (holds(condition, INSTALLING) !== false) return { when: 'installing', isChoice: unticked !== null && holds(condition, unticked) === false };
  return holds(condition, REMOVING) !== false ? { when: 'removing', isChoice: false } : null;
}

/** Whether a condition is met, going by the little that's `known`. Null too when it can't be read. */
export function holds(condition: string, known: ReadonlyMap<string, string>): Answer {
  const words = condition.slice(0, 2_000).match(/"[^"]*"|~?(?:<=|>=|<>|><|<<|>>|[=<>])|[()]|-?\d+|[$&?!]?%?[a-z_][\w.]*|\S/giu) ?? [];
  if (!words.length) return true;
  // Nobody puts so much of it into brackets.
  if (words.filter((word) => word === '(').length > 60) return null;
  let at = 0;
  const isNext = (word: string): boolean => words[at]?.toUpperCase() === word && ++at > 0;
  const joined = (i: number): Answer => {
    const joint = JOINTS[i];
    if (!joint) return single();
    let all = joined(i + 1);
    while (isNext(joint[0])) all = joint[1](all, joined(i + 1));
    return all;
  };
  const single = (): Answer => {
    if (isNext('NOT')) return not(single());
    if (isNext('(')) { const all = joined(0); if (!isNext(')')) throw new SyntaxError(); return all; }
    const isNumber = /^-?\d+$/u.test(words[at] ?? '');
    const [value, sign] = [valueOf(words[at++]), words[at] ?? ''];
    if (/^~?[<>=]/u.test(sign)) return compared(value, sign, valueOf(words[(at += 2) - 1]));
    // By itself, a text is so when it isn't empty, and a number when it isn't 0.
    return value === null ? null : isNumber ? Number(value) !== 0 : value !== '';
  };
  const valueOf = (word = ''): string | null => {
    if (/^"[^"]*"$/u.test(word)) return word.slice(1, -1);
    if (/^-?\d+$/u.test(word)) return word;
    if (!/^[$&?!]?%?[a-z_]/iu.test(word)) throw new SyntaxError();
    return known.get(/^[$&?!]/u.test(word) ? word[0]! : word) ?? null;
  };
  try { const all = joined(0); return at === words.length ? all : null; } catch { return null; }
}
/** Compares two texts the way that conditions do. With a "~" in front of the sign, big and small letters are the same. */
function compared(a: string | null, sign: string, b: string | null): Answer {
  if (a === null || b === null) return null;
  if (sign.startsWith('~')) return compared(a.toLowerCase(), sign.slice(1), b.toLowerCase());
  if (a === NEW || b === NEW) return (a === '2' || b === '2') && /^(?:=|<>)$/u.test(sign) ? sign === '<>' : null;
  const [x, y] = [a, b].map((text) => (/^-?\d+$/u.test(text) ? Number(text) : NaN)) as [number, number];
  switch (sign) {
    case '=': return a === b || x === y;
    case '<>': return a !== b && x !== y;
    case '<': return x < y;
    case '>': return x > y;
    case '<=': return x <= y;
    case '>=': return x >= y;
    case '><': return a.includes(b);
    case '<<': return a.startsWith(b);
    default: return a.endsWith(b);
  }
}

/** Does the work only once for each text. Tables can have the same one in all of their rows. */
function remembered<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => { if (!known.has(text)) known.set(text, work(text)); return known.get(text)!; };
}
