// What a part of the page remembers for as long as its map is open. Going to another tab and back finds the same folders
// open, and going into the map of a file and back finds the comparison made and the questions answered.
import { useCallback, useSyncExternalStore } from 'react';

interface Box<T> { value: T; readonly told: Set<() => void> }
const boxes = new WeakMap<object, Map<string, Box<never>>>();

/** A place for something that belongs to a map, or to a comparison. It's gone when that is. */
export function boxOf<T>(owner: object, name: string, first: () => T): Box<T> {
  let all = boxes.get(owner);
  if (!all) boxes.set(owner, all = new Map());
  let box = all.get(name) as Box<T> | undefined;
  if (!box) all.set(name, (box = { value: first(), told: new Set() }) as Box<never>);
  return box;
}

/** Like useState, for a box. It can also be set when whatever shows it is gone. */
export function useKept<T>(owner: object, name: string, first: () => T): [T, (next: T | ((was: T) => T)) => void] {
  const box = boxOf(owner, name, first);
  const watch = useCallback((changed: () => void) => { box.told.add(changed); return () => { box.told.delete(changed); }; }, [box]);
  const now = () => box.value;
  const value = useSyncExternalStore(watch, now, now);
  const set = useCallback((next: T | ((was: T) => T)) => {
    const to = typeof next === 'function' ? (next as (was: T) => T)(box.value) : next;
    if (Object.is(to, box.value)) return;
    box.value = to;
    for (const tell of [...box.told]) tell();
  }, [box]);
  return [value, set];
}
