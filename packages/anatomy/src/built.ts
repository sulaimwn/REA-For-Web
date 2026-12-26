import type { MapBuilder } from './map.js';
import type { Path, Sentence } from './types.js';

/** What the drawing of each kind of app gives back. */
export interface Built { b: MapBuilder; paths: Path[]; summary: Sentence[] }
