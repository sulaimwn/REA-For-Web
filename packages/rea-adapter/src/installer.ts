// What an installer adds to the map of the app that was in it.
import type { StudioProject } from '@rea-studio/schema';
import type { Unpacked } from './unpack/package.js';

/** `file`: what was picked. */
export interface CameIn extends Pick<Unpacked, 'about' | 'installing'> { file: string }

/** An Electron app says best what it's called and which version it is. A program often has a name for insiders, and more numbers than anybody wants. */
export function withInstaller(project: StudioProject, { file, about: { name, version }, installing }: CameIn): StudioProject {
  const { target } = project;
  const isProgram = target.appKind === 'native' || target.appKind === 'dotnet';
  return {
    ...project,
    target: {
      ...target, version: (isProgram ? version ?? target.version : target.version ?? version) ?? null,
      ...(name && (isProgram || !target.about?.productName) ? { about: { ...target.about, productName: name } } : {}),
    },
    ...(installing ? { installer: { file, ...installing } } : {}),
  };
}
