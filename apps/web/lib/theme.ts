export type Theme = 'light' | 'dark';
export const THEME_KEY = 'rea-theme';

/**
 * Runs before the page paints, so there's no flash of the wrong theme. The visitor's own choice wins; without
 * one the site follows the system, also when that changes.
 *
 * This has to live in a file without 'use client'. From a client file the layout would get a stand-in for the text
 * instead of the text, React would wait for a script while it's still in the head, lose its place there and draw the
 * whole page again without the theme (error 418, on one page change in seven).
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=matchMedia('(prefers-color-scheme: dark)');function s(){var t;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}d.dataset.theme=t==='light'||t==='dark'?t:m.matches?'dark':'light'}s();m.addEventListener('change',s)})()`;
