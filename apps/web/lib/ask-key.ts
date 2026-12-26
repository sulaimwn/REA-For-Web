// The visitor's own Claude key. It stays in this browser and only ever goes to Anthropic.
const KEY = 'rea-studio:anthropic-api-key';

export function readKey(): string {
  try {
    return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

/** `remember` keeps it after the tab closes. Where storage is blocked, the key just lives as long as the page. */
export function keepKey(key: string, remember: boolean): void {
  try {
    sessionStorage.setItem(KEY, key);
    if (remember) localStorage.setItem(KEY, key);
    else localStorage.removeItem(KEY);
  } catch { /* see above */ }
}

export function forgetKey(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch { /* nothing was kept */ }
}
