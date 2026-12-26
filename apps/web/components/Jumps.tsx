'use client';

import { useEffect } from 'react';

/**
 * Links to a place on the same page. The browser's own jump makes a step in its history that Next knows nothing of, and
 * then so are all steps made from there: going Back to one loads the page anew, and an app's map that was open is lost.
 * So the jump is made here, and its step says what the one before it said.
 */
export function Jumps() {
  useEffect(() => {
    const press = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
      const link = e.target.closest('a');
      if (!link?.hash || link.target || link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search) return;
      const place = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (!place) return;
      e.preventDefault();
      if (link.hash !== location.hash) history.pushState(history.state, '', link.href);
      place.scrollIntoView();
      // Whoever uses a keyboard goes on from there.
      if (!place.hasAttribute('tabindex')) {
        place.tabIndex = -1;
        place.dataset['jump'] = '';
        place.addEventListener('blur', () => { place.removeAttribute('tabindex'); delete place.dataset['jump']; }, { once: true });
      }
      place.focus({ preventScroll: true });
    };
    document.addEventListener('click', press);
    return () => document.removeEventListener('click', press);
  }, []);
  return null;
}
