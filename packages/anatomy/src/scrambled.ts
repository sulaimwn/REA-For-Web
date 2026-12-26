// Programs that were made hard to read when they were built. Everything in them has a made-up name, another one each time.

/** A few random letters, or signs that nobody can type. */
const isOdd = (name: string): boolean => name.length <= 3 || /[^\x20-\x7e]/u.test(name) || (name.length <= 5 && /^[A-Za-z]*\d[A-Za-z\d]*$/u.test(name));

/** Which of these names of classes were made up, where most of them are. In any other program a short name is just that. */
export function madeUp(names: readonly string[]): (name: string) => boolean {
  const all = new Set(names);
  return all.size >= 12 && [...all].filter(isOdd).length > all.size * 0.6 ? isOdd : () => false;
}
