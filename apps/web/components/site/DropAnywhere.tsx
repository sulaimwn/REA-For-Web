'use client';

import { useRouter } from 'next/navigation';
import { handOn } from '../../lib/dropped';
import { useDrop } from '../useDrop';

/** Takes an app dropped anywhere on a page to the page that looks at it. */
export function DropAnywhere() {
  const router = useRouter();
  const over = useDrop((what) => { handOn(what); router.push('/upload'); });
  return over ? <div className="drop-here" aria-hidden="true"><p>Drop it to see its map</p></div> : null;
}
