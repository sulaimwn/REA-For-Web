// What an NSIS installer does, step by step, from the script that it has in it. The script is only read, and never run, so
// what's in a variable isn't always known. Written after NSIS' own sources, which are the only description there is.
import type { InstallerAct } from '@rea-studio/schema';
import { damaged, MOST, viewOf } from './archive.js';

// The kinds of steps that matter here, by their numbers.
const GO_TO = 2, SET_FOLDER = 11, MOVE = 16, PUT_FILE = 20, SET_VARIABLE = 25, PUSH_OR_POP = 31, OPEN = 40, RUN = 41, CALL_DLL = 44, ADD_SHORTCUT = 45, REGISTER = 51;

/** The variables that come after $0 to $9 and $R0 to $R9. Then there are some that don't matter, and the script's own. Their names aren't kept. */
const VARIABLES = ['CMDLINE', 'INSTDIR', 'OUTDIR', 'EXEDIR', 'LANGUAGE', 'TEMP', 'PLUGINSDIR'];
/** The variable with the folder that files go to. */
const FOLDER = 22;
/** Windows' own folders by their numbers, with the names that scripts have for them. */
const FOLDERS: Partial<Record<number, string>> = { 2: 'SMPROGRAMS', 5: 'DOCUMENTS', 7: 'SMSTARTUP', 9: 'SENDTO', 11: 'STARTMENU', 16: 'DESKTOP', 20: 'FONTS', 21: 'TEMPLATES', 26: 'APPDATA', 28: 'LOCALAPPDATA', 35: 'COMMONPROGRAMDATA', 36: 'WINDIR', 37: 'SYSDIR', 38: 'PROGRAMFILES', 40: 'PROFILE', 43: 'COMMONFILES' };
/** The parts of the registry. A script can also leave open whether it means the user's or everybody's. */
const REGISTRY = ['HKCR', 'HKCU', 'HKLM', 'HKU'];
/** The text with the name of what's installed. */
const NAME = -3;
/** NSIS cuts off texts that are longer. */
const LONGEST = 1024;
const MOST_STEPS = 500_000;
/** What each byte is, where texts aren't in Unicode. */
const LETTERS = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i));

/** Steps of seven numbers each, and one place for all the texts in them. */
class Script {
  /** What's in the variables, as far as the script alone tells. */
  readonly variables = new Map([[FOLDER, '$INSTDIR']]);
  /** How many steps there are. */
  readonly count: number;
  private readonly view: DataView;
  private readonly steps: number;
  private language: number;
  private readonly isWide: boolean;
  private readonly texts: string;
  /** What stands for something else in a text: a letter that's meant as it is, or a code and its number. */
  private readonly codes: RegExp;
  /** The first NSIS for Unicode was made by somebody else, and has numbers of its own. */
  private readonly isFork: boolean;
  /** How many kinds of steps that one has more. */
  private more = 0;
  private work = 0;

  constructor(bytes: Uint8Array) {
    const v = this.view = viewOf(bytes);
    // Where its parts are, and how many things are in each. In an installer for 64 bits, places have eight bytes.
    const size = v.getUint32(20, true) === 0 ? 12 : 8;
    const [place, countOf] = [(part: number) => v.getUint32(4 + part * size, true), (part: number) => v.getUint32((part + 1) * size, true)];
    this.steps = place(2);
    this.count = countOf(2);
    if (this.count > MOST_STEPS || this.steps + this.count * 28 > bytes.length) throw damaged();
    this.isWide = v.getUint16(place(3), true) === 0;
    this.texts = new TextDecoder(this.isWide ? 'utf-16le' : 'windows-1252', { ignoreBOM: true }).decode(bytes.subarray(place(3), place(4)));
    // Some texts are there in several languages. English is best here, or else the first.
    this.language = place(4);
    const each = (place(5) - place(4)) / countOf(4);
    for (let at = place(4); each >= 10 && at < place(5); at += each) if (v.getUint16(at, true) === 1033) this.language = at;
    // Since NSIS 3 the lowest letters are the codes. Before, it was the highest ones.
    const isNew = (this.isWide ? /\x03[\u8080-\uffff]/ : /\x03[^\0-\x7f]{2}/).test(this.texts);
    this.isFork = this.isWide && !isNew;
    const [plain, codes] = isNew ? ['\x04', '\x01-\x03'] : this.isWide ? ['\ue000', '\ue001-\ue003'] : ['\xfc', '\xfd-\xff'];
    this.codes = new RegExp(`${plain}([^])|([${codes}])([^]${this.isWide ? '' : '{2}'})`, 'g');
    // The fork has up to two kinds of steps more, and those after them have other numbers. The first call of a DLL shows it, or the first shortcut.
    for (let step = 0; this.isFork && step < this.count; step++) {
      const kind = this.number(step, 0);
      if (kind < CALL_DLL || kind > ADD_SHORTCUT + 2) continue;
      const text = this.text(this.number(step, 1));
      const usual = /^\$PLUGINSDIR\\[^\\]+\.dll$/iu.test(text) ? CALL_DLL : /\.lnk$/iu.test(text) ? ADD_SHORTCUT : Infinity;
      if (kind >= usual) { this.more = kind - usual; break; }
    }
  }

  /** One of the numbers of a step. The first says what kind of step it is. */
  number(step: number, n: number): number { return this.view.getInt32(this.steps + step * 28 + n * 4, true); }
  kind(step: number): number { const kind = this.number(step, 0); return kind < CALL_DLL ? kind : kind - this.more; }
  /** Somebody may have made a script that keeps us busy forever. */
  spend(work: number): void { if ((this.work += work) > MOST.list) throw damaged(); }

  /** A text with what's known of the variables in it. Below 0 are the ones that are there in several languages. */
  text(n: number, deep = 0): string {
    // In front of a language's texts are ten bytes that say which one it is.
    const at = n < 0 ? this.view.getUint32(this.language + 10 + (-1 - n) * 4, true) : n;
    const plain = this.texts.slice(at, at + LONGEST).split('\0', 1)[0]!;
    const whole = plain.replace(this.codes, (_, letter: string | undefined, code: string, more: string) => letter ?? this.meant(code.charCodeAt(0), more, deep));
    this.spend(plain.length + whole.length);
    return whole.slice(0, LONGEST);
  }
  /** What a code and its number stand for. */
  private meant(code: number, more: string, deep: number): string {
    const bits = this.isWide ? more.charCodeAt(0) : LETTERS.indexOf(more[0]!) | (LETTERS.indexOf(more[1]!) << 8);
    const n = this.isFork ? bits & 0x7fff : (bits & 0x7f) | ((bits >> 1) & 0x3f80);
    const kind = code < 4 ? 4 - code : code & 3;
    if (kind === 1) return this.variables.get(n) ?? `$${n < 10 ? n : n < 20 ? `R${n - 10}` : VARIABLES[n - 20] ?? `_${n}_`}`;
    if (kind === 3) return deep < 4 ? this.text(-1 - n, deep + 1) : '';
    // Where these two are is in the registry, under a name that's a text here.
    if (bits & 0x80) return `$${this.text(bits & 0x3f, 4).startsWith('Common') ? 'COMMONFILES' : 'PROGRAMFILES'}${bits & 0x40 ? '64' : ''}`;
    return `$${FOLDERS[bits & 0xff] ?? `FOLDER_${bits & 0xff}`}`;
  }
}

/** A step that puts a file somewhere. */
export interface Put {
  step: number;
  /** With slashes, and mostly with a variable in front: `$INSTDIR/resources/app.asar`. */
  path: string;
  /** Where it is among the files. */
  at: number;
  /** In milliseconds since 1970, or 0. */
  changed: number;
  /** The last jump over this step. What comes before that jump is for another case than this, as with "if" and "else". */
  jump: number;
  /** It's only put there when there's nothing yet. */
  isSpare: boolean;
}
export interface Course {
  puts: Put[];
  /** The programs that shortcuts lead to, those that it starts, and those that it starts and waits for. */
  programs: [linked: string[], started: string[], awaited: string[]];
  /** What it does besides that. */
  acts: InstallerAct[];
  /** What it installs, by its own name. */
  name: string;
}
/** What paths in the app's own folder begin with. */
export const APP = '$INSTDIR/';

const slashed = (path: string): string => path.replaceAll('\\', '/');
/** Windows counts tenths of a microsecond since 1601. */
const timeOf = (low: number, high: number): number => (high === -1 ? 0 : Math.max(0, Math.round(((high >>> 0) * 2 ** 32 + (low >>> 0)) / 1e4 - 11_644_473_600_000)));
/** The program in a command, with quotes around it or not. */
const programOf = (command: string): string | null => { const path = /^"?([^"]+?\.exe)(?=["\s]|$)/iu.exec(command)?.[1]; return path ? slashed(path) : null; };

/** Goes through all steps in order. Which of them are really taken only shows when an installer runs. */
export function follow(bytes: Uint8Array): Course {
  const script = new Script(bytes);
  const [puts, programs, acts]: [Put[], Course['programs'], InstallerAct[]] = [[], [[], [], []], []];
  const jumps: { step: number; to: number }[] = [];
  /** Folders to go back to. */
  const folders: string[] = [];
  let pushed = '';
  for (let step = 0; step < script.count; step++) {
    const number = (n: number) => script.number(step, n);
    const text = (n: number) => script.text(number(n));
    const start = (command: string, how: 0 | 1 | 2) => { const program = programOf(command); if (program) programs[how].push(program); };
    // A command that has only a variable for its program doesn't tell anybody anything.
    const run = (command: string) => { if (!/^"?\$(?:R?\d|_\d+_)(?:["\s]|$)/u.test(command)) acts.push({ act: 'runs', command, when: 'installing' }); };
    const folder = script.variables.get(FOLDER) ?? '$OUTDIR';
    switch (script.kind(step)) {
      case GO_TO:
        if (number(1) > step + 1) jumps.push({ step, to: number(1) - 1 });
        break;
      case PUSH_OR_POP: {
        // A script that goes to another folder for a while keeps the first one on the pile. In old versions of NSIS, that's for each folder.
        if (number(2)) { if (number(1) === FOLDER) script.variables.set(FOLDER, folders.pop() ?? folder); break; }
        const what = text(1);
        if (what === folder) folders.push(folder);
        if (!what.startsWith('/')) pushed = what;
        break;
      }
      case SET_FOLDER: {
        // It may come back from there in a variable that's for anything, like $R0. What's in those isn't followed here.
        const to = text(1);
        if (number(2)) script.variables.set(FOLDER, /^\$R?\d$/u.test(to) ? folders.pop() ?? to : to || folder);
        break;
      }
      case SET_VARIABLE: {
        const to = number(1);
        if (to !== FOLDER && to < 20 + VARIABLES.length) break;
        // It can also be only a part of the text.
        if (number(3) || number(4)) script.variables.delete(to); else script.variables.set(to, text(2));
        break;
      }
      case PUT_FILE: {
        while (jumps.length && jumps.at(-1)!.to <= step) jumps.pop();
        const name = text(2);
        const isWhole = /^(?:\$[^\\/]+[\\/]|[a-z]:|\\\\)/iu.test(name);
        puts.push({ step, path: slashed(isWhole ? name : `${folder}\\${name}`), at: number(3) >>> 0, changed: timeOf(number(4), number(5)), jump: jumps.at(-1)?.step ?? -1, isSpare: (number(1) & 7) === 1 });
        if (puts.length > MOST.files) throw damaged();
        break;
      }
      case MOVE: {
        // Some put everything elsewhere first, and then move all of it.
        const [from, to] = [slashed(`${text(1)}/`), slashed(`${text(2)}/`)];
        if (from.startsWith(APP) || !to.startsWith(APP)) break;
        script.spend(puts.length);
        for (const put of puts) if (put.path.startsWith(from)) put.path = to + put.path.slice(from.length);
        break;
      }
      case ADD_SHORTCUT:
        acts.push({ act: 'shortcut', at: text(1), to: text(2) });
        start(text(2), 0);
        break;
      case RUN:
        run(text(1));
        start(text(1), number(2) || number(3) ? 2 : 1);
        break;
      case OPEN:
        // This can also be for a page on the web, or a text to read.
        if (programOf(text(2))) run(`"${text(2)}" ${text(3)}`.trim());
        start(text(2), number(5) & 0x40 ? 2 : 1);
        break;
      case CALL_DLL:
        // This one runs commands without a window. The command is pushed right before, and its settings after that.
        if (/\\nsExec\.dll$/iu.test(text(1))) run(pushed);
        break;
      case REGISTER:
        // There can be bytes instead of a text.
        acts.push({ act: 'registry', key: `${number(1) < 0 ? REGISTRY[number(1) & 15] ?? 'HK' : 'SHCTX'}\\${text(2)}`, name: text(3), value: number(5) === 3 ? '' : text(4) });
        break;
    }
  }
  return { puts, programs, acts, name: script.text(NAME) };
}
