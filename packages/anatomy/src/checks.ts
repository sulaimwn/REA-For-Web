// Settings and facts a reader may want to look at. Each one is something REA read in the app, with a plain
// explanation of what it means. None of them says the app is unsafe.
import type { StudioNode } from '@rea-studio/schema';
import { permissionMeaning } from './android-words.js';
import type { PartIndex } from './parts.js';
import { basename, displayName, isUnlikelyEndpoint, lineOf, nodesOf, type NodeOf, type ProjectIndex } from './project.js';
import type { Check, Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

const setting = (w: NodeOf<'window'>, name: string) => w.webPreferences.find((p) => p.name === name)?.value;

function windowChecks(ix: ProjectIndex): Check[] {
  const out: Check[] = [];
  for (const w of nodesOf(ix, 'window')) {
    const at = ref(`${basename(w.sourcePath)}${lineOf(w.evidence) ?? ''}`, [w.id]);
    const add = (name: string, title: string, text: Sentence) => out.push({ id: `${name}:${w.id}`, title, text, ids: [w.id] });
    const node = setting(w, 'nodeIntegration');
    const isolation = setting(w, 'contextIsolation');
    if (node === true && isolation === false) add('node', 'A page can use Node.js', say`The window opened at ${at} turns on ${ref('nodeIntegration', [w.id])} and turns off ${ref('contextIsolation', [w.id])}. Code on the page can then read files and start programs.`);
    else if (node === true) add('node', 'Node.js is on for a window', say`The window opened at ${at} turns on ${ref('nodeIntegration', [w.id])}. ${isolation === true ? 'It also keeps context isolation on, which stops the page’s own scripts from using Node.js.' : 'Whether the page’s own scripts can use Node.js depends on context isolation, which isn’t set here. Electron 12 and later turn it on by default.'}`);
    if (isolation === false && node !== true) add('isolation', 'The page and preload script share one world', say`The window opened at ${at} turns off ${ref('contextIsolation', [w.id])}, so code on the page can reach what the preload script set up.`);
    if (setting(w, 'sandbox') === false) add('sandbox', 'A window runs outside the sandbox', say`The window opened at ${at} turns off ${ref('sandbox', [w.id])}. Electron 20 and later turn it on by default.`);
    if (setting(w, 'webSecurity') === false) add('websecurity', 'A window ignores the same-origin rule', say`The window opened at ${at} turns off ${ref('webSecurity', [w.id])}, so its pages may read data from other sites.`);
    if (setting(w, 'allowRunningInsecureContent') === true) add('insecure', 'Secure pages may load insecure code', say`The window opened at ${at} turns on ${ref('allowRunningInsecureContent', [w.id])}.`);
    if (setting(w, 'webviewTag') === true) add('webview', 'Pages may embed other sites', say`The window opened at ${at} turns on ${ref('webviewTag', [w.id])}.`);
  }
  return out;
}

export function buildChecks(ix: ProjectIndex, parts: PartIndex): Check[] {
  const out = windowChecks(ix);
  const plain = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && /^(http|ws):\/\//iu.test(e.value) && !/^(http|ws):\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0|www\.w3\.org|schemas\.)/iu.test(e.value));
  if (plain.length) out.push({ id: 'http', title: 'Addresses without encryption', ids: plain.map((e) => e.id), text: say`${list(plain.map((e) => ref(e.value, [e.id])), 3)} ${plain.length === 1 ? 'starts' : 'start'} with http:// rather than https://. Anything sent there could be read on the way.` });

  const components = nodesOf(ix, 'android-component').filter((c) => c.exported === true && !c.launcher && parts.partOf.get(c.id)!.owner === null);
  if (components.length) out.push({ id: 'exported', title: 'Parts other apps can open', ids: components.map((c) => c.id), text: say`${capital(count(components.length, 'part'))} of this app ${components.length === 1 ? 'is' : 'are'} marked as open to other apps: ${list(components.map((c) => ref(displayName(c), [c.id])), 4)}. The manifest may still ask callers for a permission.` });
  const strong = nodesOf(ix, 'android-permission').filter((p) => /\.(SYSTEM_ALERT_WINDOW|MANAGE_EXTERNAL_STORAGE|REQUEST_INSTALL_PACKAGES|PACKAGE_USAGE_STATS|QUERY_ALL_PACKAGES|ACCESS_BACKGROUND_LOCATION|READ_SMS|READ_CALL_LOG|WRITE_SETTINGS)$/u.test(p.name));
  if (strong.length) out.push({ id: 'permissions', title: 'Far-reaching permissions', ids: strong.map((p) => p.id), text: say`It asks for ${list(strong.map((p) => ref(permissionMeaning(p.name)?.label ?? displayName(p), [p.id], false)), 4)}. Few apps need ${strong.length === 1 ? 'this' : 'these'}.` });

  const imports = nodesOf(ix, 'native-import');
  const named = (pattern: RegExp) => imports.filter((i) => pattern.test(i.entryPoint.replace(/^_+/u, '')));
  const native: [id: string, title: string, found: StudioNode[], text: string][] = [
    ['programs', 'It can start other programs', named(/^(CreateProcess(AsUser|WithToken|WithLogon)?[AW]|ShellExecute(Ex)?[AW]|WinExec|system|popen|execl?v?p?e?|posix_spawnp?|fork)$/u), 'These functions start another program. Many ordinary programs use them.'],
    ['other-memory', 'It can change another program’s memory', named(/^(WriteProcessMemory|VirtualAllocEx|CreateRemoteThread(Ex)?|NtWriteVirtualMemory|NtMapViewOfSection|ptrace)$/u), 'Debuggers and profilers do this, and so do programs that inject code.'],
    ['keys', 'It can watch the keyboard or mouse', named(/^(SetWindowsHookEx[AW]|GetAsyncKeyState|GetKeyboardState|RegisterRawInputDevices|GetRawInputData)$/u), 'Games and shortcut tools use these, and so do key loggers.'],
    ['debugger', 'It checks for a debugger', named(/^(CheckRemoteDebuggerPresent|NtQueryInformationProcess)$/u), 'Some programs behave differently while being studied.'],
  ];
  for (const [id, title, found, text] of native) if (found.length) out.push({ id, title, ids: found.map((n) => n.id), text: say`It borrows ${list(found.map((n) => ref(displayName(n), [n.id])), 4)}. ${text}` });
  return out;
}
