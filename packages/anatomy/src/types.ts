// The anatomy of an app: a StudioProject retold the way a person would explain it.
//
// A StudioProject is REA's evidence graph. It has several nodes for one thing (a JavaScript file is a
// `process`, a `file` and a `module`) and link names that mean nothing to a reader (`maps_to`). The
// anatomy groups nodes into parts, sorts the parts into lanes that read left to right, joins them with
// links and end-to-end paths, and says what was found in plain sentences.
//
// Rules:
// - Every card, row, link, phrase and check points back to node or edge ids, so nothing is said that
//   can't be opened as evidence.
// - Grouping and wording are ours, never REA's. A link that needs a guess of ours is `heuristic`.
// - Nothing here claims absence. An empty lane says what wasn't found.
import type { Deed } from './installing.js';
import type { SourceRange } from './code.js';
import type { Purpose } from './purposes.js';
import type { StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';

export type AppKind = StudioProject['target']['appKind'];

/** Kinds are drawn by family, so they stay distinguishable without reading the label. */
export type KindFamily = 'runtime' | 'boundary' | 'system' | 'code' | 'gap';

/** How sure a link is: seen in the app, worked out step by step from its code, or a guess of this site's. */
export type Certainty = 'observed' | 'inferred' | 'heuristic';

/** One thing in the app, made of every node that describes it. */
export interface Part {
  /** The name of its file alone, where `name` has some of its path to tell it from others of that name. */
  short?: string;
  /** The main node's id. Stable for a project, so links to parts can be shared. */
  id: string;
  /** All nodes that are this part, main node first. */
  nodes: StudioNode[];
  /** Short name, e.g. `main.js` or `window.notesApi`. */
  name: string;
  /** Where it lives, when that isn't in the name: a folder, library or address. */
  where: string | null;
  /** What it is, in plain words, e.g. `Main process` or `Message`. */
  type: string;
  family: KindFamily;
  /** Who it belongs to: null for the app itself, else the dependency or runtime it came with. */
  owner: string | null;
}

/** A link between two parts, merging every edge between them that means the same thing. */
export interface PartLink {
  from: string;
  to: string;
  /** Reads from → to, e.g. `sends`. */
  verb: string;
  /** Reads to → from, e.g. `sent by`. */
  passive: string;
  certainty: Certainty;
  edges: StudioEdge[];
}

/** Text with a pointer to its evidence. */
export interface Ref {
  text: string;
  ids: string[];
  /** Identifiers, paths and names are set in the code face. */
  code: boolean;
}
export type Phrase = string | Ref;
export type Sentence = Phrase[];

export interface Row {
  id: string;
  label: string;
  /** What to call it away from its card, when the label only makes sense under the card's title. */
  alone?: string;
  detail: string | null;
  /** Node ids; empty when the row only explains something. */
  ids: string[];
  code: boolean;
  /** REA saw it but couldn't read its name or value. */
  unresolved: boolean;
}

export interface Card {
  id: string;
  title: string;
  note: string | null;
  /** The card's own part. Empty for a card that only groups its rows. */
  ids: string[];
  code: boolean;
  family: KindFamily;
  rows: Row[];
  /** Came with a dependency or the runtime, so it's drawn folded. */
  quiet: boolean;
  /** REA couldn't read this fully; says why in a few words. */
  gap: string | null;
}

export interface Lane {
  id: string;
  title: string;
  hint: string;
  cards: Card[];
  /** Shown when the lane has no cards. Says what wasn't found, never that it doesn't exist. */
  empty: string;
}

export type WireKind = 'message' | 'call' | 'use';

/** A line on the map between two cards or rows. */
export interface Wire {
  id: string;
  /** Card or row ids. */
  from: string;
  to: string;
  kind: WireKind;
  certainty: Certainty;
  /** Rows this line stands for when several were bundled into one, including both ends. */
  through: string[];
  /** It also runs from `to` to `from`. */
  both?: true;
  /** One of many between the same two cards. The line with this id stands for all of them until this one is picked. */
  within?: string;
}

/** One hop along a path, from one place on the map to the next. */
export interface PathStep {
  /** The card or row it starts from, when that's drawn. Null when a path starts outside the app. */
  from: string | null;
  /** The card or row it arrives at, when that's drawn. */
  at: string | null;
  text: Sentence;
  ids: string[];
  /** `file:line` when REA recorded one. */
  where: string | null;
  /** The exact place, to look its code up. */
  range?: SourceRange;
  /** The card or row of the file its code is in, when that's drawn. */
  file?: string;
  certainty: Certainty;
}

/** One chain through the app from start to finish, e.g. a button's message to the code that answers it. */
export interface Path {
  id: string;
  title: string;
  code: boolean;
  steps: PathStep[];
}

/** Something a reader may want to look at. Neutral: it isn't a finding of a flaw. */
export interface Check {
  /** The same on a line with others, to finish "It can …", or as a sentence of its own. Only for apps that people look at many of at once. */
  short?: string;
  fact?: string;
  id: string;
  title: string;
  text: Sentence;
  ids: string[];
}

/** What one of the program's own functions calls outside of it. Only of programs, and only when it says something. */
export interface Borrowing {
  /** The function that people wrote. What the compiler made of pieces of it counts as this one. */
  id: string;
  calls: { id: string; purpose: Purpose; /** Fits the purpose, but proves nothing by itself. */ weak: boolean }[];
}

/** What an Android app's code uses of the phone, and whether Android lets it. Only in maps made without REA. */
export interface PhoneUse {
  /** `camera`, `location`: a name from names/android-parts.ts. */
  id: string;
  title: string;
  /** Finishes "It has code that …". */
  does: string;
  /** About the person holding the phone. */
  personal: boolean;
  /** `named`: the code only names where the phone keeps it. `refused`: it takes a permission that the app doesn't ask for. */
  standing: 'can' | 'named' | 'refused';
  /** The functions of Android's that it's told by. */
  ids: string[];
  /** The libraries whose code does it, when the app's own code doesn't. */
  libraries: string[];
  /** The permissions that go with it, of those the app asks for. */
  permissions: string[];
  /** The parts of the app whose code gets there, the closest first. */
  parts: string[];
}

export interface Anatomy {
  appKind: AppKind;
  lanes: Lane[];
  wires: Wire[];
  paths: Path[];
  summary: Sentence[];
  checks: Check[];
  /** Questions this project's evidence can speak to, with real names in them. */
  questions: string[];
  /** Node id → card or row id that stands for it on the map. */
  places: Map<string, string>;
  borrowing: Borrowing[];
  phone: PhoneUse[];
  /** Browser extensions: what it sees and does in the websites that somebody visits, and what each permission is for. One fact a sentence. */
  sees: Sentence[];
  asksFor: Sentence[];
  /** What the app's installer does with a computer besides copying files to it. */
  installing: Deed[];
}
