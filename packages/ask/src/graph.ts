// Names and searchable text for nodes, in REA's terms. The page and the lookups use the anatomy's plainer names;
// these add what people may type instead: full paths, libraries, classes and members.
import type { StudioNode } from '@rea-studio/schema';

/** A node's full name, e.g. `user32.dll!MessageBoxW` or `main handle(notes:save)`. */
export function nodeName(n: StudioNode): string {
  switch (n.kind) {
    case 'ipc-channel':
      return n.channel ?? `dynamic channel (${n.channelExpression ?? '?'})`;
    case 'ipc-handler':
      return `${n.side} ${n.operation}(${n.channel ?? n.channelExpression ?? '?'})`;
    case 'window':
      return `BrowserWindow in ${n.sourcePath}`;
    case 'process':
      return `${n.role} process: ${n.path}`;
    case 'bridge-api':
      return `window.${n.apiKey ?? '?'}`;
    case 'storage':
      return n.name ?? `${n.storageKind} (key not resolved)`;
    case 'worker':
      return n.resolvedPath ?? n.expression ?? 'worker';
    case 'link-scheme':
      return n.scheme ? `${n.scheme}://` : `link scheme (${n.schemeExpression ?? '?'})`;
    case 'file':
      return n.path === '' ? 'artifact root' : n.path;
    case 'endpoint':
      return n.value;
    case 'external-module':
      return n.specifier;
    case 'package':
      return `${n.name}${n.version ? `@${n.version}` : ''}`;
    case 'source-map':
      return n.path ?? n.label;
    case 'analysis-gap':
      return n.path || n.label;
    case 'source-file':
    case 'module':
    case 'native-addon':
    case 'bundle-chunk':
      return n.path;
    case 'assembly':
      return `${n.name}${n.version ? ` ${n.version}` : ''} (.NET assembly)`;
    case 'managed-type':
      return n.fullName;
    case 'managed-method':
      return `${n.declaringType}.${n.name}`;
    case 'native-import':
      return n.library ? `${n.library}!${n.entryPoint}` : n.entryPoint;
    case 'external-member':
      return `${n.declaringType ? `${n.declaringType}.` : ''}${n.name}(${n.parameterTypes.join(', ')})`;
    case 'native-function':
      return `${n.name} @ ${n.address}`;
    case 'android-component':
      return `${n.componentType} ${n.className}`;
    case 'android-permission':
    case 'browser-permission':
      return n.name;
  }
}

/** Text that search matches against, in lower case. */
export function searchableText(n: StudioNode): string {
  const parts: string[] = [n.kind, nodeName(n), n.label];
  if ('path' in n && typeof n.path === 'string') parts.push(n.path);
  if (n.kind === 'module') parts.push(...n.exportNames);
  if (n.kind === 'bridge-api') for (const member of n.members) parts.push(member, `${nodeName(n)}.${member}`);
  if (n.kind === 'endpoint' || n.kind === 'storage') parts.push(n.mechanism);
  if (n.kind === 'managed-type') parts.push(...n.fields);
  if (n.kind === 'native-import') parts.push(n.managedName ?? '');
  if (n.kind === 'android-component') parts.push(n.className, ...n.intentActions, ...(n.opens ?? []));
  if (n.kind === 'native-addon') parts.push(...(n.requestedMembers ?? []));
  return parts.join(' ').toLowerCase();
}
