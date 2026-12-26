import type { Thumb } from '../../lib/preview';

/** An app's map at thumbnail size, drawn from its real parts and links. */
export function ThumbMap({ thumb }: { thumb: Thumb }) {
  return (
    <svg className="thumb" viewBox={`0 0 ${thumb.w} ${thumb.h}`} aria-hidden="true">
      <rect width={thumb.w} height={thumb.h} fill="var(--mat)" />
      <path d={grid(thumb.w, thumb.h)} stroke="rgb(var(--grid) / 0.1)" strokeWidth="1" fill="none" />
      {thumb.lines.map((l, i) => <path key={i} d={l.d} fill="none" stroke={l.message ? 'var(--message)' : 'var(--wire)'} strokeWidth={l.message ? 1.2 : 0.9} opacity={l.message ? 0.95 : 0.7} />)}
      {thumb.boxes.map((b, i) => (
        <g key={i} opacity={b.quiet ? 0.5 : 1}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="1.6" fill="var(--card)" />
          {Array.from({ length: b.rows }, (_, r) => {
            const y = b.y + ((r + 1.900) / (b.rows + 1.900)) * b.h;
            return y < b.y + b.h - 1 ? <rect key={r} x={b.x + 3.5} y={y} width={b.w * (0.4 + ((r * 37 + i * 17) % 40) / 100)} height="1.1" fill="#8fa49a" /> : null;
          })}
          <rect x={b.x + 3.5} y={b.y + 3} width={b.w * 0.5} height="1.8" fill="#1d332a" />
        </g>
      ))}
    </svg>
  );
}

function grid(w: number, h: number): string {
  const lines: string[] = [];
  for (let x = 16; x < w; x += 16) lines.push(`M${x} 0V${h}`);
  for (let y = 16; y < h; y += 16) lines.push(`M0 ${y}H${w}`);
  return lines.join('');
}
