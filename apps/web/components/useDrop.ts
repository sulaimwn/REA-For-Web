import { useEffect, useRef, useState } from 'react';
import { dropped, type Dropped } from '../lib/dropped';

/**
 * Takes files dropped anywhere on the page, and says whether some are being held over it. A file that missed the box
 * would otherwise make the browser open it and leave the page. Null for a page that has nothing to do with files.
 */
export function useDrop(take: ((what: Dropped) => void) | null): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(take);
  useEffect(() => { latest.current = take; });
  useEffect(() => {
    const hasFiles = (e: DragEvent) => latest.current !== null && (e.dataTransfer?.types.includes('Files') ?? false);
    const drag = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (e.relatedTarget === null) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      latest.current?.(dropped(e));
    };
    window.addEventListener('dragover', drag);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', drag);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}
