// What code does that any program could, by what the reader calls it, in everyday words.

/** Stands for the programs whose names only running the code would tell. */
export const UNNAMED = 'program:?';
/** What stands in brackets behind a member: whose account, which place. */
export const givenIn = (member: string): string | null => /\(([^()]+)\)$/u.exec(member)?.[1] ?? null;
/** The same, to finish "That code …". */
export const computerDoes = (member: string): string => { const words = computerWords(member); return words[0]!.toLowerCase() + words.slice(1); };
export const computerWords = (member: string): string => {
  const of = givenIn(member);
  if (member === 'eval') return 'Runs text as code';
  if (member === 'download and run') return 'Downloads a script and runs it';
  if (member === 'scrambled') return 'Hides what some of it does';
  if (member.startsWith('environment')) return of === 'all' ? 'Puts all environment variables into one text' : `Reads the environment variable ${of ?? '?'}`;
  return `Names ${of ?? 'a place'}, where keys are kept`;
};
