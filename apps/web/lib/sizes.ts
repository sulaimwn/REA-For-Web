/** Sizes and times the way a person would say them. */
export const megabytes = (bytes: number): string => {
  const mb = bytes / 1_048_576;
  return mb >= 100 ? `${Math.round(mb)} MB` : mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

/** Time left at the average speed so far. Null until there's enough to go on. */
export function timeLeft(loaded: number, total: number, elapsedMs: number): string | null {
  if (elapsedMs < 3000 || loaded <= 0 || loaded >= total) return null;
  const seconds = (elapsedMs / loaded) * (total - loaded) / 1000;
  if (seconds < 10) return 'a few seconds left';
  if (seconds < 55) return `about ${Math.ceil(seconds / 10) * 10} seconds left`;
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? 'about a minute left' : `about ${minutes} minutes left`;
}

/** What the server takes from one visitor at a time. */
export const MOST_UPLOAD = 512 * 1_048_576;
