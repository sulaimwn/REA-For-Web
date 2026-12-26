// The apps the tests ask about, converted from the committed REA fixtures.
import { readFileSync } from 'node:fs';
import { prepareAnatomy } from '@rea-studio/anatomy';
import { toStudioProject } from '@rea-studio/rea-adapter';
import type { StudioProject } from '@rea-studio/schema';
import { indexApp, type AppIndex } from '../src/tools.js';

const samples = new URL('../../../../fixtures/samples/', import.meta.url);

export function project(file: string): StudioProject {
  return toStudioProject(JSON.parse(readFileSync(new URL(file, samples), 'utf8')), { reaVersion: /\.rea-(\d+\.\d+\.\d+)\.json$/u.exec(file)![1]! });
}
export async function app(from: string | StudioProject, title?: string): Promise<AppIndex> {
  const made = typeof from === 'string' ? project(from) : from;
  await prepareAnatomy(made.target.appKind);
  return indexApp(made, title);
}
/** The id of the part with this name and type. */
export function idOf({ parts }: AppIndex, name: string, type?: string): string {
  const found = parts.parts.filter((p) => p.name === name && (!type || p.type === type));
  if (found.length !== 1) throw new Error(`${found.length} parts called ${name}${type ? ` (${type})` : ''}`);
  return found[0]!.id;
}
