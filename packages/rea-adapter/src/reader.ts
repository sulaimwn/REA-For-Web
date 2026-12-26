// Who made a map that REA had no part in.
export const FIRST_LOOK = 'first-look';
/**
 * The version goes up whenever this reader starts to find something that it didn't find before. Two maps of the same
 * app can then say whether they were made by the same reader. `tests/reader.test.ts` notices when it has to.
 */
export const READER = { package: 'rea-for-web', version: '3', operation: FIRST_LOOK } as const;
