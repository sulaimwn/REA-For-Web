// Sorts many names into topics by how they're written: `vscode:browserView:setTheme`, `DISCORD_CLIPBOARD_COPY`,
// `clipboard.copyImage`. Names of one kind nearly always start alike, and a list of topics says more than one of names.

import { pushTo } from './project.js';

export interface Topic<T> {
  /** What its names start with, less what all names start with: `CLIPBOARD_`. */
  title: string;
  items: T[];
}

/** A name in its words, each with the marks after it: `browserView:`, `setTheme`. */
const wordsOf = (name: string): string[] => name.match(/[^:/._\-\s$]*[:/._\-\s$]+|[^:/._\-\s$]+$/gu) ?? [name];
/** `get-window-state` and `get-guid` have nothing in common but the verb. Before a dot or a colon it would be a name. */
const VERB = /^(?:add|allow|are|ask|can|cancel|change|check|clear|close|copy|create|cut|delete|did|disable|do|emit|enable|execute|exit|fetch|find|focus|get|handle|has|hide|init|install|invoke|is|launch|list|load|log|make|maximize|minimize|move|new|notify|on|open|paste|pause|pick|play|post|quit|read|register|reload|remove|rename|request|reset|resize|resolve|restart|restore|resume|run|save|search|select|send|set|should|show|start|stop|submit|sync|test|toggle|trigger|uninstall|unregister|unsafe|update|upload|use|was|will|write)[-_\s]+$/iu;

/** `_$_` between the parts of a name is how one maker of such names writes it: `web_$_Session_$_stop`. */
export const readable = (name: string): string => name.replaceAll('_$_', ' › ');
/** A topic's title without the marks at its end: `CLIPBOARD` for `CLIPBOARD_`. */
export const bareTitle = (title: string): string => readable(title).replace(/[^\p{L}\p{N}]+$/u, '') || title;

/** `start`: what nearly all names start with, which `title` leaves out. `rest`: names that are alone, or only start with a verb. */
export function topicsOf<T>(items: readonly T[], nameOf: (item: T) => string, least = 3): { start: string; topics: Topic<T>[]; rest: T[] } {
  const all = items.map((item) => ({ item, words: wordsOf(nameOf(item)) }));
  let shared = 0;
  let start = '';
  for (;;) {
    const counts = new Map<string, number>();
    for (const { words } of all) if (words.length > shared + 1 && words.slice(0, shared).join('') === start) counts.set(words[shared]!, (counts.get(words[shared]!) ?? 0) + 1);
    const [word, times] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (times < items.length * 0.9 || items.length < 6) break;
    start += word;
    shared++;
  }
  const groups = new Map<string, typeof all>();
  const rest: T[] = [];
  for (const x of all) {
    const inside = x.words.slice(0, shared).join('') === start;
    const word = inside && x.words.length > shared + 1 ? x.words[shared]! : null;
    if (word === null || VERB.test(word)) rest.push(x.item);
    else pushTo(groups, word, x);
  }
  const topics: Topic<T>[] = [];
  for (let [title, list] of groups) {
    if (list.length < least) { rest.push(...list.map((x) => x.item)); continue; }
    for (let at = shared + 1; list.every((x) => x.words.length > at + 1 && x.words[at] === list[0]!.words[at]); at++) title += list[0]!.words[at];
    topics.push({ title, items: list.map((x) => x.item) });
  }
  // In the order they were given.
  const order = new Map(items.map((item, i) => [item, i]));
  return { start, topics: topics.sort((a, b) => b.items.length - a.items.length || a.title.localeCompare(b.title)), rest: rest.sort((a, b) => order.get(a)! - order.get(b)!) };
}
