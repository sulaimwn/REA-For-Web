// Reads the decoded AndroidManifest.xml that REA's JADX provider returns (`inspect_android_package`
// → `manifest.text`). The manifest is JADX's decoding of the APK's binary XML; this only lists the
// declared components and until when a permission is asked for. Element and attribute names are fixed
// by Android, so a small reader suffices.

export type AndroidComponentType = 'activity' | 'service' | 'receiver' | 'provider';

export interface ManifestComponent {
  componentType: AndroidComponentType;
  /** Fully qualified class name (relative `.Name` entries resolved against the package). */
  className: string;
  /** `android:exported`; null when the manifest doesn't say. */
  exported: boolean | null;
  intentActions: string[];
  /** Content provider authorities. */
  authorities: string | null;
  /** Declares MAIN + LAUNCHER: the app's home-screen entry. */
  launcher: boolean;
  /** What a caller needs, from the component or the whole application; null for nothing, absent when it isn't one single permission. */
  permission?: string | null;
  /** Hosts, schemes and file types from its intent filters. */
  opens: string[];
  /** Its aliases, when they were asked for. */
  aliases?: Alias[];
}
export interface Alias { name: string; exported: boolean | null; permission: string | null; launcher: boolean; intentActions: string[]; opens: string[] }

/** For one component. A manifest made to be hostile can combine a few hundred schemes and hosts into tens of thousands of addresses. */
const MAX_OPENS = 200;

const ELEMENT = /<(activity-alias|activity|service|receiver|provider)(?=[\s/>])([^>]*?)(\/>|>([\s\S]*?)<\/\1\s*>)/gu;
const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`\\bandroid:${name}\\s*=\\s*"([^"]*)"`, 'u').exec(attrs);
  return m ? (m[1] as string).replace(/&amp;/gu, '&').replace(/&quot;/gu, '"').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>') : null;
};

/**
 * What the `<data>` of a component's intent filters lets it open. Android reads all the `<data>` of one filter together:
 * its schemes combine with its hosts, and a host without a scheme counts for nothing.
 */
function opened(body: string): string[] {
  const out = new Set<string>();
  // Cut at each end tag, so that a body full of empty filters is gone through once.
  for (const upToEnd of body.split(/<\/intent-filter\s*>/u).slice(0, -1)) {
    const filter = upToEnd.slice(upToEnd.lastIndexOf('<intent-filter'));
    const data = [...filter.matchAll(/<data(?=[\s/>])([^>]*)>/gu)].map((d) => d[1] as string);
    const all = (name: string) => [...new Set(data.flatMap((d) => attr(d, name) || []))];
    const hosts = [...new Set(data.flatMap((d) => {
      const host = attr(d, 'host');
      const port = attr(d, 'port');
      return host ? [port ? `${host}:${port}` : host] : [];
    }))];
    const add = (text: string) => out.size < MAX_OPENS && out.add(text);
    for (const scheme of all('scheme')) {
      if (hosts.length === 0) add(`${scheme}:`);
      for (const host of hosts) if (!add(`${scheme}://${host}`)) break;
    }
    for (const type of all('mimeType')) add(type);
  }
  return [...out];
}

/** The permission a caller needs, or nothing when a content provider asks for different ones to read and to write. */
function permissionOf(tag: string, attrs: string, application: string | null): { permission?: string | null } {
  // An alias has its own access rules, which say nothing about the activity behind it.
  if (tag === 'activity-alias') return {};
  // An empty permission on the component switches the application's off.
  const own = (attr(attrs, 'permission') ?? application) || null;
  const read = tag === 'provider' ? attr(attrs, 'readPermission') ?? own : own;
  const write = tag === 'provider' ? attr(attrs, 'writePermission') ?? own : own;
  return read === write ? { permission: read } : {};
}

/** The last Android version each permission is asked on. A permission listed without a limit has none, however often it's listed. */
export function permissionLimits(manifestText: string): Map<string, number | null> {
  const limits = new Map<string, number | null>();
  for (const [, attrs = ''] of manifestText.matchAll(/<uses-permission(?:-sdk-\d+)?(?=[\s/>])([^>]*)>/gu)) {
    const name = attr(attrs, 'name');
    if (!name) continue;
    const max = attr(attrs, 'maxSdkVersion');
    const limit = max !== null && /^\d{1,6}$/u.test(max) ? Number(max) : null;
    const known = limits.get(name);
    limits.set(name, known === undefined ? limit : known === null || limit === null ? null : Math.max(known, limit));
  }
  return limits;
}

/** `apart`: an alias is told apart from the activity it leads to, rather than counted as part of it. */
export function manifestComponents(manifestText: string, packageName: string, { apart = false } = {}): ManifestComponent[] {
  const components = new Map<string, ManifestComponent>();
  const aliases: { of: string; alias: Alias }[] = [];
  const application = attr(/<application\b([^>]*)>/u.exec(manifestText)?.[1] ?? '', 'permission');
  for (const m of manifestText.matchAll(ELEMENT)) {
    const tag = m[1] as string;
    const attrs = m[2] as string;
    const body = m[4] ?? '';
    const rawName = attr(attrs, tag === 'activity-alias' ? 'targetActivity' : 'name');
    if (!rawName) continue;
    const className = rawName.startsWith('.') ? `${packageName}${rawName}` : rawName.includes('.') ? rawName : `${packageName}.${rawName}`;
    const exported = attr(attrs, 'exported');
    const intentActions = [...body.matchAll(/<action\b[^>]*\bandroid:name\s*=\s*"([^"]+)"/gu)].map((a) => a[1] as string);
    const categories = [...body.matchAll(/<category\b[^>]*\bandroid:name\s*=\s*"([^"]+)"/gu)].map((a) => a[1] as string);
    const component: ManifestComponent = {
      componentType: tag === 'activity-alias' ? 'activity' : (tag as AndroidComponentType),
      className,
      // An alias has separate access rules; it cannot change its target's exported flag.
      exported: tag === 'activity-alias' || exported === null ? null : exported === 'true',
      intentActions,
      authorities: attr(attrs, 'authorities'),
      launcher: intentActions.includes('android.intent.action.MAIN') && categories.includes('android.intent.category.LAUNCHER'),
      ...permissionOf(tag, attrs, application),
      opens: opened(body),
    };
    const key = `${component.componentType} ${className}`;
    if (apart && tag === 'activity-alias') {
      aliases.push({ of: key, alias: { name: attr(attrs, 'name') ?? '', exported: exported === null ? null : exported === 'true', permission: (attr(attrs, 'permission') ?? application) || null, launcher: component.launcher, intentActions, opens: component.opens } });
      continue;
    }
    // An <activity-alias> is another entry into its target activity (often the launcher): merge it in.
    const same = components.get(key);
    if (same) {
      same.launcher ||= component.launcher;
      same.exported = same.exported === true || component.exported === true ? true : same.exported ?? component.exported;
      same.intentActions = [...new Set([...same.intentActions, ...component.intentActions])];
      same.opens = [...new Set([...same.opens, ...component.opens])].slice(0, MAX_OPENS);
      if (component.permission !== undefined) same.permission = component.permission;
    } else components.set(key, component);
  }
  for (const { of, alias } of aliases) { const target = components.get(of); if (target) { (target.aliases ??= []).push(alias); target.launcher ||= alias.launcher; } }
  return [...components.values()];
}

interface PackageResult {
  package_name?: unknown;
  manifest?: { text?: unknown };
}

/**
 * Which classes belong to the app (rather than bundled libraries): those in the package's namespace
 * or in the package of a declared component.
 */
export function androidAppClassFilter(inspectAndroidPackage: unknown): (className: string) => boolean {
  const result = (inspectAndroidPackage as { normalized_result?: PackageResult } | null)?.normalized_result;
  const packageName = typeof result?.package_name === 'string' ? result.package_name : '';
  const text = typeof result?.manifest?.text === 'string' ? result.manifest.text : '';
  const prefixes = new Set<string>(packageName ? [`${packageName}.`] : []);
  for (const c of manifestComponents(text, packageName)) {
    const dot = c.className.lastIndexOf('.');
    if (dot > 0) prefixes.add(c.className.slice(0, dot + 1));
  }
  return (className) => [...prefixes].some((p) => className.startsWith(p));
}
