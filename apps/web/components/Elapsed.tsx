import { useEffect, useState } from 'react';

/** How long something has been going, in words that don't tick every second once it's been a while. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="num">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>;
}
