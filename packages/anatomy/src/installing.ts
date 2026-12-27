// What an app's installer does with a computer, besides copying files to it, in plain words. It goes by the installer's own
// script and tables. Nothing was run, so this is what the installer is written to do.
import type { Installer, InstallerAct } from '@rea-studio/schema';
import type { Sentence } from './types.js';
import { list, ref, say } from './words.js';

export interface Deed {
  id: string;
  title: string;
  text: Sentence;
  /** What that goes by, the way the installer has it. */
  lines: string[];
  /** It goes further than most people expect of putting an app on a computer. */
  isNotable: boolean;
}

type Of<A extends InstallerAct['act']> = Extract<InstallerAct, { act: A }>;
interface Kind {
  id: string;
  title: string;
  /** `names`: what was found, each once. */
  text: (names: string[]) => Sentence;
  /** What this act does in that way: a name to call it by. Null when it's something else. */
  sees: (a: InstallerAct) => string | null;
  isNotable?: boolean;
}

/** For a program that closes others by where they are. */
const ITS_FOLDER = 'whatever runs from its folder';
/** None of these is a part of the map, so they lead nowhere. */
const some = (names: readonly string[], most = 4): Sentence => list(names.map((n) => (n === ITS_FOLDER ? n : ref(n, []))), most);
/** The program in a command: `"C:\Notes\Notes.exe" --hidden` is Notes.exe. Some only pass on what they're given, and then it's that. */
function programOf(command: string): string {
  const inner = /^\s*"?(?:[^"\s]*[\\/])?cmd(?:\.exe)?"?\s+\/[ck]\s+(.+)$/iu.exec(command)?.[1] ?? /^\s*"?(?:[^"]*[\\/])?explorer(?:\.exe)?"?\s+("?[^/].*)$/iu.exec(command)?.[1] ?? /\bpowershell(?:\.exe)?"?\s.*?-File\s+(.+)$/iu.exec(command)?.[1];
  if (inner && inner.length < command.length) return programOf(inner);
  return (/^\s*"([^"]+)"/u.exec(command)?.[1] ?? /^\s*(\S+?\.(?:exe|dll|cmd|bat|msi|ps1|sh))\b/iu.exec(command)?.[1] ?? command.trim().split(/\s+/u)[0] ?? '').split(/[\\/]/u).at(-1)!;
}
/** Commands that only have a look: whether something is running, or there already. */
const ONLY_LOOKS = /\btasklist\b|\{\s*exit\s+\d\s*\}|\bcertutil(?:\.exe)?"?\s+-store\b|\bsc(?:\.exe)?"?\s+query|\bnetsh(?:\.exe)?"?\s+\w+\s+show\b|\/select,/iu;
/** The same for a path, which has no options after it. */
const nameIn = (path: string): string => path.replace(/^"|"$/gu, '').split(/[\\/]/u).at(-1)!;
const registry = (key: RegExp, name: (a: Of<'registry'>, m: RegExpExecArray) => string | null) => (a: InstallerAct): string | null => { const m = a.act === 'registry' ? key.exec(a.key) : null; return m && a.act === 'registry' ? name(a, m) : null; };
const command = (pattern: RegExp, name: (m: RegExpExecArray, command: string) => string = (_, c) => programOf(c)) => (a: InstallerAct): string | null => { const text = a.act === 'runs' && a.when === 'installing' ? a.command : a.act === 'script' && a.when === 'installing' ? a.text : null; const m = text === null ? null : pattern.exec(text); return m && name(m, text!); };
const file = (path: RegExp) => (a: InstallerAct): string | null => (a.act === 'file' ? path.exec(a.path)?.slice(1).find((x) => x !== undefined) ?? null : null);
const any = (...all: Kind['sees'][]): Kind['sees'] => (a) => { for (const sees of all) { const name = sees(a); if (name !== null) return name; } return null; };

/** The most telling first. Each act goes to the first that knows it. */
const KINDS: Kind[] = [
  {
    id: 'driver', title: 'It installs a driver', isNotable: true, text: (n) => say`${some(n)}. A driver runs inside of the system itself, with more rights than any program.`,
    sees: any(command(/pnputil(?:\.exe)?"?\s.*?\b([^\s"\\/]{1,100}\.inf)|\b(?:modprobe|dkms install)\s+(\S+)|kextload\s+(\S+)/iu, (m) => (m[1] ?? m[2] ?? m[3])!)),
  },
  {
    // Whether it's installed as well isn't said anywhere. The program may do that later.
    id: 'driver-file', title: 'It brings a driver along', isNotable: true, text: (n) => say`${some(n)}. Once a driver is installed, it runs inside of the system itself, with more rights than any program.`,
    sees: file(/([^/]+\.(?:sys|kext))(?:\/|$)/iu),
  },
  {
    id: 'certificate', title: 'It adds a certificate that the computer then trusts', isNotable: true, text: () => ['Whoever has the key to such a certificate can vouch for programs or websites on this computer.'],
    sees: command(/certutil(?:\.exe)?"?\s.*-addstore|add-trusted-cert|update-ca-certificates|Import-Certificate/iu, () => 'a certificate'),
  },
  {
    id: 'hook', title: 'It puts itself in front of another program', isNotable: true, text: (n) => say`When ${some(n)} is started, Windows starts something else instead.`,
    sees: registry(/\\Image File Execution Options\\([^\\]+)$/iu, (a, m) => (/^debugger$/iu.test(a.name) ? m[1]! : null)),
  },
  {
    id: 'service', title: 'It keeps running in the background', isNotable: true, text: (n) => say`It installs ${n.length === 1 ? 'the service' : 'the services'} ${some(n)}. The system runs ${n.length === 1 ? 'it' : 'them'}, also when nobody is signed in.`,
    sees: any((a) => (a.act === 'service' ? a.name : null), registry(/\\CurrentControlSet\\Services\\([^\\]+)$/iu, (_, m) => m[1]!), command(/\bsc(?:\.exe)?"?\s+create\s+"?([^\s"]+)|New-Service\s+(?:-Name\s+)?"?([^\s"]+)|systemctl\s+(?:--\S+\s+)*enable\s+(?:--\S+\s+)*"?([\w@.-]+)/iu, (m) => (m[1] ?? m[2] ?? m[3])!), file(/(?:^|\/)(?:lib|etc)\/systemd\/system\/([^/]+\.service)$|(?:^|\/)Library\/LaunchDaemons\/([^/]+)\.plist$/u)),
  },
  {
    id: 'starts', title: 'It starts by itself', isNotable: true, text: (n) => say`Whenever somebody signs in, the system starts ${some(n)}.`,
    sees: any(registry(/\\CurrentVersion\\Run(?:Once)?$/iu, (a) => programOf(a.value) || a.name), (a) => (a.act === 'registers' && a.what === 'start-up' ? a.name : a.act === 'shortcut' && /\$SMSTARTUP|\{(?:user|common|auto)startup\}|StartupFolder/iu.test(a.at) ? nameIn(a.to) : null), file(/(?:^|\/)etc\/xdg\/autostart\/([^/]+)\.desktop$/u), file(/(?:^|\/)Library\/LaunchAgents\/([^/]+)\.plist$/u)),
  },
  {
    id: 'task', title: 'It sets up a task that runs again and again', isNotable: true, text: (n) => say`The system starts ${some(n)} on a schedule.`,
    sees: any(command(/schtasks(?:\.exe)?"?\s.*\/create\b.*?\/tn\s+(?:"([^"]+)"|(\S+))|Register-ScheduledTask\b.*?-TaskName\s+(?:"([^"]+)"|(\S+))/isu, (m) => (m[1] ?? m[2] ?? m[3] ?? m[4])!), file(/(?:^|\/)etc\/cron\.(?:d|hourly|daily|weekly|monthly)\/([^/]+)$/u)),
  },
  {
    id: 'others', title: 'It changes how other services start', isNotable: true, text: (n) => say`${some(n)}.`,
    sees: command(/\bsc(?:\.exe)?"?\s+config\s+(?:"([^"]+)"|(\S+))\s.*\bstart=|Set-Service\s+(?:-Name\s+)?(\S+)\s.*-StartupType/iu, (m) => (m[1] ?? m[2] ?? m[3])!),
  },
  {
    id: 'source', title: 'It adds a place that software comes from', isNotable: true, text: (n) => say`${some(n)}. The system then looks for updates there too, along with its own.`,
    sees: any(file(/(?:^|\/)(etc\/apt\/sources\.list\.d\/[^/]+|etc\/yum\.repos\.d\/[^/]+)$/u), command(/\bdeb\s+(?:\[[^\]]*\]\s*)?(https?:\/\/[^\s"'\\]+)|baseurl=(https?:\/\/[^\s"'\\]+)|(\/etc\/apt\/sources\.list\.d\/[\w.-]+)|(\/etc\/yum\.repos\.d\/[\w.-]+)/u, (m) => (m[1] ?? m[2] ?? m[3] ?? m[4])!)),
  },
  {
    id: 'firewall', title: 'It changes the firewall', isNotable: true, text: () => ['Programs on other computers can then reach it, or it can reach them, where Windows would have asked.'],
    sees: command(/netsh(?:\.exe)?"?\s+(?:advfirewall|firewall)\s.*?\badd\b|New-NetFirewallRule|\bufw\s+allow|firewall-cmd/iu, () => 'a rule'),
  },
  {
    id: 'browser', title: 'Browser extensions can start it', isNotable: true, text: (n) => say`It registers ${some(n)} with browsers. Their extensions can start it then, and exchange messages with it.`,
    sees: any(registry(/\\NativeMessagingHosts\\([^\\]+)$/iu, (_, m) => m[1]!), file(/native-messaging-hosts\/([^/]+)\.json$/iu)),
  },
  {
    id: 'root-program', title: 'It leaves a program that runs with all rights', isNotable: true, text: (n) => say`Whoever starts ${some(n)}, it runs as if the administrator had. Electron’s own sandbox needs that on some systems.`,
    sees: command(/chmod\s+(?:[24]7\d\d|u\+s)\s+(?:--\s+)?["']?([^\n"';|&]+)/u, (m) => m[1]!.trim().split('/').at(-1)!),
  },
  {
    id: 'installs', title: 'It installs other things too', isNotable: true, text: (n) => say`${some(n)}.`,
    // Told to be silent, a setup program does its work without a question.
    sees: command(/(?:vc_?redist|vcredist|ndp\d|dotnet|windowsdesktop-runtime|webview2|MicrosoftEdge|dxwebsetup|dxsetup|oalinst|bonjour|npcap|winpcap)[^\s"]*\.(?:exe|msi)|msiexec(?:\.exe)?"?\s.*\/i\b|^(?!.*unins)(?:(?!\.exe"?\s).)*\.exe"?\s(?:.*\s)?\/(?:S|silent|verysilent|quiet|qn)\b/iu),
  },
  {
    id: 'script', title: 'It runs a script with all rights', isNotable: true, text: (n) => say`The system runs ${some(n)} as the administrator, as part of installing the package.`,
    sees: (a) => (a.act === 'script' && a.when === 'installing' && !a.asUser ? a.name : null),
  },
  {
    id: 'own-script', title: 'It runs a script', text: (n) => say`${some(n)}, with the rights of whoever installs it.`,
    sees: (a) => (a.act === 'script' && a.when === 'installing' && a.asUser ? a.name : null),
  },
  {
    id: 'links', title: 'Links can open it', text: (n) => say`Those that start with ${some(n.map((x) => `${x}://`))}.`,
    sees: any((a) => (a.act === 'registers' && a.what === 'link' ? a.name : null), registry(/(?:^HKCR|\\Classes)\\([a-z][\w.+-]*)$/iu, (a, m) => (/^URL Protocol$/iu.test(a.name) ? m[1]! : null))),
  },
  {
    id: 'files', title: 'It opens files', text: (n) => say`Those that end in ${some(n, 8)}.`,
    sees: any((a) => (a.act === 'registers' && a.what === 'file-type' ? a.name : null), registry(/(?:^HKCR|\\Classes)\\(\.[\w-]+)(?:\\|$)/iu, (_, m) => m[1]!)),
  },
  {
    id: 'variables', title: 'It changes settings that all programs see', text: (n) => say`${some(n)}.${n.some((x) => /^path$/iu.test(x)) ? ' With its folder in PATH, its commands work in every terminal.' : ''}`,
    sees: any((a) => (a.act === 'variable' ? a.name : null), registry(/\\Session Manager\\Environment$|^HK(?:CU|EY_CURRENT_USER)\\Environment$/iu, (a) => a.name)),
  },
  {
    id: 'closes', title: 'It closes programs that are running', text: (n) => say`Before it copies its files: ${some(n)}.`,
    sees: command(/taskkill(?:\.exe)?"?\s.*?\/im\s+(?:"([^"]+)"|(\S+))|\b(?:pkill|killall)\s+(?:-\S+\s+)*(?:"([^"]+)"|(\S+))|\bStop-Process\b/iu, (m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? ITS_FOLDER),
  },
  {
    id: 'older', title: 'It removes an older version first', text: () => ['By that one’s own uninstaller.'],
    sees: command(/^"?[^"]*\bunins(?:tall\w*|\d+)\.exe\b|^"?[^"]*old-uninstaller\.exe\b/iu, () => 'it'),
  },
  { id: 'runs', title: 'It starts programs while it installs', text: (n) => say`${some(n)}.`, sees: (a) => (a.act === 'runs' && a.when === 'installing' ? programOf(a.command) || null : null) },
];

const lineOf = (a: InstallerAct): string => {
  switch (a.act) {
    case 'registry': return `${a.key}${a.name ? `, ${a.name}` : ''}${a.value ? `: ${a.value}` : ''}`;
    case 'runs': return a.command;
    case 'script': return a.text;
    case 'service': return `${a.name}: ${a.command}`;
    case 'shortcut': return `${a.at} → ${a.to}`;
    case 'variable': return `${a.name}=${a.value}`;
    case 'file': return a.path;
    case 'registers': return a.name;
  }
};

/** What's looked at of one command, of all scripts together, and of any other text. It's enough for real ones, and nobody can keep the page busy with more. */
const [COMMAND, LINES] = [1_000, 5_000];
/** The commands of a script, one on each line. A line can go on in the next one, and the rest of a line with a # is only for people. */
const linesOf = (text: string): string[] => text.replace(/[`\\^]\r?\n[ \t]*/gu, ' ').split('\n').map((l) => l.trim().slice(0, COMMAND)).filter((l) => l !== '' && !/^(?:#|::|rem\s)/iu.test(l));

/** Nothing for an installer that only copies files, makes shortcuts and puts itself on the list of installed apps. */
export function buildInstalling({ rights, acts }: Installer): Deed[] {
  const found = new Map<Kind, { names: Set<string>; lines: Set<string>; /** Nothing of it happens unasked. */ isChoice: boolean }>();
  const put = (kind: Kind, name: string, line: string, isChoice = false) => { const known = found.get(kind); if (known) { known.names.add(name); known.lines.add(line); known.isChoice &&= isChoice; } else found.set(kind, { names: new Set([name]), lines: new Set([line]), isChoice }); };
  let lines = 0;
  for (const given of acts) {
    const a = given.act === 'runs' ? { ...given, command: given.command.slice(0, COMMAND) } : given;
    if (a.act === 'runs' && ONLY_LOOKS.test(a.command)) continue;
    if (a.act === 'script') {
      // One script can do several of these things, and each is worth its own word.
      const parts = linesOf(a.text).slice(0, LINES - lines);
      lines += parts.length;
      for (const kind of KINDS) {
        if (kind.id === 'script' || kind.id === 'own-script') { if (kind.sees(a) !== null) put(kind, a.name, `# ${a.name}\n${a.text}`); } else for (const text of parts) { const name = kind.sees({ ...a, text }); if (name !== null) put(kind, name, text); }
      }
      continue;
    }
    for (const kind of KINDS) { const name = kind.sees(a); if (name !== null) { put(kind, name, lineOf(a), a.isChoice); break; } }
  }
  const isInstalled = [...found.keys()].some((kind) => kind.id === 'driver');
  const deeds = KINDS.filter((kind) => kind.id !== 'driver-file' || !isInstalled).flatMap((kind) => { const f = found.get(kind); return f ? [{ id: kind.id, title: kind.title, text: [...kind.text([...f.names]), ...(f.isChoice ? [' Only if that’s chosen while installing.'] : [])], lines: [...f.lines], isNotable: kind.isNotable === true }] : []; });
  if (rights === 'administrator') deeds.push({ id: 'rights', title: 'It asks for the administrator’s rights', text: ['It installs the app for everybody who uses the computer, or in a place that only the administrator may change.'], lines: [], isNotable: false });
  return deeds;
}
