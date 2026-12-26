/** Splits a table written as words with spaces between them. */
export const w = (s: string): readonly string[] => s.trim().split(/\s+/u);
