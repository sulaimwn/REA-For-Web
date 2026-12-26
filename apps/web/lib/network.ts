/**
 * The network an address belongs to, for counting visitors. A home gets a whole range of IPv6 addresses, so those count
 * by their first 56 bits, as uploads do (packages/pipeline/src/admission.ts).
 */
export function networkOf(address: string): string {
  const ip = address.trim().toLowerCase();
  if (!ip.includes(':')) return ip;
  const mapped = /^(?:0*:)*:?(?:ffff:)(\d+\.\d+\.\d+\.\d+)$/u.exec(ip)?.[1];
  if (mapped) return mapped;
  const [left = '', right] = ip.split('::');
  const head = left ? left.split(':') : [];
  const tail = right ? right.split(':') : [];
  const words = right === undefined ? head : [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
  const start = words.slice(0, 4).map((word) => Number.parseInt(word, 16) || 0);
  return `${start.slice(0, 3).map((n) => n.toString(16)).join(':')}:${((start[3] ?? 0) & 0xff00).toString(16)}::/56`;
}
