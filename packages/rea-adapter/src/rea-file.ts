// The file REA's own command writes: `rea-agents analyze-javascript-application app.asar --evidence_output my.rea.json`.
// Turning it into a map needs nothing but this package, so the site can do it in the visitor's browser.
import type { StudioProject } from '@rea-studio/schema';
import { ReaOutputError } from './errors.js';
import { adaptReaResult, SUPPORTED_OPERATION } from './index.js';

type Loose = Record<string, unknown>;
const object = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);

/** REA's files don't say which release wrote them. */
export const UNKNOWN_VERSION = 'unknown';

/** Whether REA wrote this, whatever it holds. */
export const isReaFile = (v: unknown): boolean => object(v) && ('normalized_result' in v || 'evidence_bundle' in v || ('evidence_format' in v && Array.isArray(v['records'])));

/**
 * The map in one of REA's files. Only its analysis of JavaScript apps comes as a single result; the other kinds take
 * several, which the analyze command puts together.
 */
export function projectFromReaFile(v: unknown): StudioProject {
  const records = object(v) && Array.isArray(v['records']) ? v['records'] : [v];
  const found = records.filter((r): r is Loose => object(r) && r['operation'] === SUPPORTED_OPERATION && 'normalized_result' in r);
  if (!found.length) throw new ReaOutputError('This file from REA holds no analysis of a JavaScript or Electron app.');
  const subject = found[0]!['subject'];
  const name = object(subject) && typeof subject['name'] === 'string' ? subject['name'] : undefined;
  return adaptReaResult(found[0], { reaVersion: UNKNOWN_VERSION, ...(name ? { targetName: name } : {}) }).project;
}
