import type { KindFamily } from '@rea-studio/anatomy';

/** The mark for a kind of part. Decorative: the kind is always also written out. */
export function Shape({ family }: { family: KindFamily }) {
  return <span className={`shape shape--${family}`} aria-hidden="true" />;
}
