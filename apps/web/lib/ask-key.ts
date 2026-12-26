// The visitor's own Claude key, and which model they like answers from. The key stays in this browser and only ever
// goes to Anthropic.
import { ASK_MODELS, DEFAULT_ASK_MODEL, type AskModel } from '@rea-studio/ask/models';

const KEY = 'rea-studio:anthropic-api-key';
const MODEL = 'rea-ask-model';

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

/** Without a key only the free model works. With one, whatever they picked last. */
export function readModel(hasKey: boolean): AskModel | 'free' {
  if (!hasKey) return 'free';
  let kept: string | null = null;
  try { kept = localStorage.getItem(MODEL); } catch { /* not kept */ }
  return kept === 'free' ? 'free' : ASK_MODELS.find((m) => m.id === kept)?.id ?? DEFAULT_ASK_MODEL;
}
export function keepModel(model: AskModel | 'free'): void {
  try { localStorage.setItem(MODEL, model); } catch { /* it just won't be remembered */ }
}

export function forgetKey(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch { /* nothing was kept */ }
}
