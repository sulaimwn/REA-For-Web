// What an installer does with a computer, in words. The acts are the way real installers have them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstallerAct } from '@rea-studio/schema';
import { prepareInstalling } from '../src/index.js';
import { buildInstalling } from '../src/installing.js';
import { plainText } from '../src/words.js';
import { draw, FIXTURES, project } from './apps.js';

const says = (acts: InstallerAct[], rights: 'administrator' | 'user' | null = null) => buildInstalling({ file: 'Setup.exe', rights, acts }).map((d) => `${d.title}. ${plainText(d.text)}`);
const value = (key: string, name: string, v = ''): InstallerAct => ({ act: 'registry', key, name, value: v });
const runs = (command: string): InstallerAct => ({ act: 'runs', command, when: 'installing' });

describe('what installing an app does', () => {
  it('is nothing worth a word when it only copies files and lists itself', () => {
    assert.deepEqual(says([value('HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Notes', 'DisplayName', 'Notes'), { act: 'shortcut', at: '$SMPROGRAMS\\Notes.lnk', to: '$INSTDIR\\Notes.exe' }, { act: 'runs', command: '"$INSTDIR\\old.exe" /S', when: 'removing' }], 'user'), []);
  });

  it('says what starts by itself, and how', () => {
    assert.deepEqual(says([value('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Notes', '"$INSTDIR\\Notes.exe" --hidden'), { act: 'shortcut', at: '{userstartup}\\Sync.lnk', to: '{app}\\Sync Notes.exe' }]), ['It starts by itself. Whenever somebody signs in, the system starts Notes.exe and Sync Notes.exe.']);
    assert.deepEqual(says([runs('taskkill /F /IM "Tiny Notes.exe"'), runs('taskkill /im sync.exe /f')]), ['It closes programs that are running. Before it copies its files: Tiny Notes.exe and sync.exe.']);
    assert.deepEqual(says([{ act: 'service', name: 'NotesSync', command: 'sync.exe', isAutomatic: true }, runs('sc.exe create "NotesUpdate" binPath= "$INSTDIR\\update.exe"')]), ['It keeps running in the background. It installs the services NotesSync and NotesUpdate. The system runs them, also when nobody is signed in.']);
    assert.deepEqual(says([runs('schtasks /create /tn "Notes Update" /tr "$INSTDIR\\update.exe" /sc daily')]), ['It sets up a task that runs again and again. The system starts Notes Update on a schedule.']);
    assert.deepEqual(says([{ act: 'file', path: 'Library/LaunchDaemons/com.example.notes.plist' }, { act: 'file', path: 'etc/cron.daily/notes' }]).map((s) => s.split('.')[0]), ['It keeps running in the background', 'It sets up a task that runs again and again']);
  });

  it('tells what it does from what it asks about', () => {
    const start = value('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Notes', 'Notes.exe');
    assert.deepEqual(says([{ ...start, isChoice: true }]), ['It starts by itself. Whenever somebody signs in, the system starts Notes.exe. Only if that’s chosen while installing.']);
    assert.deepEqual(says([{ ...start, isChoice: true }, { act: 'shortcut', at: '{userstartup}\\Sync.lnk', to: '{app}\\Sync.exe' }]), ['It starts by itself. Whenever somebody signs in, the system starts Notes.exe and Sync.exe.']);
  });

  it('looks through commands that only pass others on, and past those that change nothing', () => {
    assert.deepEqual(says([
      runs('"$SYSDIR\\cmd.exe" /C tasklist /FI "IMAGENAME eq Notes.exe" | find "Notes.exe"'), runs('"certutil" -store root d69b56'), runs('powershell.exe -C "if (Get-Command x) { exit 0 } else { exit 1 }"'), runs('"explorer" /select,"$EXEDIR\\inst_cat.cmd"'),
    ]), []);
    assert.deepEqual(says([
      runs('"$WINDIR\\explorer.exe" "$INSTDIR\\Notes.exe"'), runs('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\\resources\\first run.ps1"'), runs('cmd /c "$INSTDIR\\usb\\notes-usb.exe" /S'),
      runs('"$PLUGINSDIR\\old-uninstaller.exe" /S /KEEP_APP_DATA'), runs('powershell.exe -C "Get-CimInstance Win32_Process | % { Stop-Process -Id $_.ProcessId }"'), runs('"sc" config dot3svc start= auto'), runs('"netsh" advfirewall firewall delete rule name=Notes'),
    ]), [
      'It changes how other services start. dot3svc.', 'It installs other things too. notes-usb.exe.', 'It closes programs that are running. Before it copies its files: whatever runs from its folder.',
      'It removes an older version first. By that one’s own uninstaller.', 'It starts programs while it installs. Notes.exe, first run.ps1 and netsh.',
    ]);
  });

  it('knows what a package’s script does with all rights, line by line', () => {
    const text = '#!/bin/bash\nset -e\nln -sf "/opt/Notes/notes" /usr/bin/notes\nchmod 4755 \'/opt/Notes/chrome-sandbox\' || true\necho "deb [arch=amd64] https://packages.example.com/apt stable main" > /etc/apt/sources.list.d/notes.list\nsystemctl enable notes-sync.service\n';
    const deeds = buildInstalling({ file: 'notes.deb', rights: null, acts: [{ act: 'script', name: 'postinst', text, when: 'installing' }] });
    assert.deepEqual(deeds.map((d) => `${d.title}. ${plainText(d.text)}`), [
      'It keeps running in the background. It installs the service notes-sync.service. The system runs it, also when nobody is signed in.',
      'It adds a place that software comes from. https://packages.example.com/apt. The system then looks for updates there too, along with its own.',
      'It leaves a program that runs with all rights. Whoever starts chrome-sandbox, it runs as if the administrator had. Electron’s own sandbox needs that on some systems.',
      'It runs a script with all rights. The system runs postinst as the administrator, as part of installing the package.',
    ]);
    assert.deepEqual(deeds[0]!.lines, ['systemctl enable notes-sync.service']);
    assert.match(deeds[3]!.lines[0]!, /^# postinst\n#!\/bin\/bash/u);
  });

  it('tells a driver that it installs from one that only lies there', () => {
    const lies: InstallerAct = { act: 'file', path: 'drivers/notes.sys' };
    assert.deepEqual(says([lies]), ['It brings a driver along. notes.sys. Once a driver is installed, it runs inside of the system itself, with more rights than any program.']);
    assert.deepEqual(says([lies, runs('pnputil.exe /add-driver "$INSTDIR\\drivers\\notes.inf" /install')]), ['It installs a driver. notes.inf. A driver runs inside of the system itself, with more rights than any program.']);
  });

  it('tells whose rights a script has', () => {
    const script = (asUser: boolean): InstallerAct => ({ act: 'script', name: 'SetUp', text: 'x = 1', when: 'installing', ...(asUser ? { asUser } : {}) });
    assert.deepEqual([says([script(false)]), says([script(true)])], [['It runs a script with all rights. The system runs SetUp as the administrator, as part of installing the package.'], ['It runs a script. SetUp, with the rights of whoever installs it.']]);
  });

  it('finds all that a script does, and only that', () => {
    const script = (text: string) => says([{ act: 'script', name: 'postinst', text, when: 'installing' }]).slice(0, -1);
    assert.deepEqual(script('# systemctl enable never.service\nsystemctl enable a.service\nsystemctl --now enable b.service\n  # ufw allow 80\n'), ['It keeps running in the background. It installs the services a.service and b.service. The system runs them, also when nobody is signed in.']);
    assert.deepEqual(script('Register-ScheduledTask `\r\n  -TaskName "Notes Update" `\r\n  -Action $a'), ['It sets up a task that runs again and again. The system starts Notes Update on a schedule.']);
  });

  it('isn’t kept busy by an installer that somebody made for that', () => {
    const start = performance.now();
    for (const text of ['pnputil ', 'sc config a ', 'a.exe ', 'certutil ', 'schtasks /create ', 'chmod u+s ', 'powershell -File ', 'x', 'cmd /c ', 'taskkill /im "', 'deb [', 'msiexec ']) {
      const long = text.repeat(Math.floor(60_000 / text.length));
      says([...Array.from({ length: 300 }, () => runs(long)), { act: 'script', name: 'postinst', text: `${long}\n`.repeat(20), when: 'installing' }]);
    }
    assert.ok(performance.now() - start < 4_000, `${Math.round(performance.now() - start)} ms`);
  });

  it('is a part of what’s said of the app in short, where it goes further than most', async () => {
    await prepareInstalling();
    const short = async (acts: InstallerAct[]) => (await draw({ ...project(FIXTURES.find((f) => f.startsWith('tiny-electron'))!), installer: { file: 'Setup.exe', rights: null, acts } })).anatomy.summary.map(plainText).filter((s) => s.startsWith('Installing'));
    const start = value('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Notes', 'Notes.exe');
    assert.deepEqual(await short([value('HKCR\\.note', '', 'Notes.Document')]), []);
    assert.deepEqual(await short([start, runs('sc create sync')]), ['Installing it does more than copy its files: it keeps running in the background and it starts by itself.']);
    assert.deepEqual(await short([start, runs('sc create sync'), runs('schtasks /create /tn a'), runs('certutil -addstore root a.cer')]), ['Installing it does more than copy its files: it adds a certificate that the computer then trusts, it keeps running in the background and two more things.']);
  });

  it('names links, files, browsers and what else it brings along', () => {
    assert.deepEqual(says([value('HKCU\\Software\\Classes\\notes', 'URL Protocol'), value('HKCU\\Software\\Classes\\notes\\shell\\open\\command', '', '"$INSTDIR\\Notes.exe" "%1"'), value('HKCR\\.note', '', 'Notes.Document'), { act: 'registers', what: 'file-type', name: '.md' }]), ['Links can open it. Those that start with notes://.', 'It opens files. Those that end in .note and .md.']);
    assert.deepEqual(says([value('HKLM\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.example.notes', '', '$INSTDIR\\host.json'), runs('"$PLUGINSDIR\\vc_redist.x64.exe" /quiet /norestart'), runs('taskkill /F /IM Notes.exe'), runs('"$INSTDIR\\Notes.exe"')], 'administrator').map((s) => s.split('.')[0]), ['Browser extensions can start it', 'It installs other things too', 'It closes programs that are running', 'It starts programs while it installs', 'It asks for the administrator’s rights']);
  });
});
