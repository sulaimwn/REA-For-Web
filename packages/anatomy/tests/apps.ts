// Every committed REA analysis, turned into a map.
import { readdirSync, readFileSync } from 'node:fs';
import { toStudioProject } from '@rea-studio/rea-adapter';
import type { StudioProject } from '@rea-studio/schema';
import { buildAnatomy, buildParts, indexProject, prepareAnatomy, type Anatomy, type PartIndex, type ProjectIndex } from '../src/index.js';

const samples = new URL('../../../../fixtures/samples/', import.meta.url);
/** Small apps the adapter's tests recorded, with every way to write a message. */
const recorded = new URL('../../../rea-adapter/tests/samples/', import.meta.url);
export const FIXTURES = readdirSync(samples).filter((f) => /\.rea-\d+\.\d+\.\d+\.json$/u.test(f)).sort();

export const project = (file: string): StudioProject =>
  toStudioProject(JSON.parse(readFileSync(new URL(file, FIXTURES.includes(file) ? samples : recorded), 'utf8')), { reaVersion: /\.rea-(\d+\.\d+\.\d+)\.json$/u.exec(file)![1]!, retainedTimeoutEvidence: 'allow' });

export interface App { project: StudioProject; ix: ProjectIndex; parts: PartIndex; anatomy: Anatomy }
export async function draw(from: string | StudioProject): Promise<App> {
  const made = typeof from === 'string' ? project(from) : from;
  await prepareAnatomy(made.target.appKind);
  const ix = indexProject(made);
  const parts = buildParts(ix);
  return { project: made, ix, parts, anatomy: buildAnatomy(made, ix, parts) };
}
