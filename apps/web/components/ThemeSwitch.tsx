'use client';

import { useEffect, useState } from 'react';

const KEY = 'rea-theme';
type Theme = 'light' | 'dark';

/**
 * Runs before the page paints, so there's no flash of the wrong theme. The visitor's own choice wins; without
 * one the site follows the system, also when that changes.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=matchMedia('(prefers-color-scheme: dark)');function s(){var t;try{t=localStorage.getItem('${KEY}')}catch(e){}d.dataset.theme=t==='light'||t==='dark'?t:m.matches?'dark':'light'}s();m.addEventListener('change',s)})()`;

export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    const read = () => setTheme(document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light');
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className="theme" aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`} onClick={() => {
      document.documentElement.dataset['theme'] = next;
      try { localStorage.setItem(KEY, next); } catch { /* It just won't be remembered. */ }
    }}>
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {theme === 'dark'
          ? <><circle cx="10" cy="10" r="3.6" /><path d="M10 1.800v2M10 16.200v2M1.800 10h2M16.200 10h2M4.200 4.200l1.400 1.400M14.400 14.400l1.400 1.400M15.800 4.200l-1.400 1.400M5.600 14.400l-1.400 1.400" /></>
          : <path d="M16.800 11.800A7.200 7.200 0 0 1 8.200 3.200a7.200 7.200 0 1 0 8.600 8.600Z" />}
      </svg>
    </button>
  );
}
