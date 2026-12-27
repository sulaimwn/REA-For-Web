/** Adds to the list under this key. A new list for each new item would take the square of their number, and an app in one file has tens of thousands of them. */
export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
