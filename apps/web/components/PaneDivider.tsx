import { useEffect, useState, type CSSProperties } from 'react';

const bounds = { left: [220, 380, 290], right: [290, 460, 370] } as const;
type Side = keyof typeof bounds;
type Sizes = Record<Side, number>;
const clamp = (side: Side, n: number) => Math.max(bounds[side][0], Math.min(bounds[side][1], n));

export function usePaneSizes() {
  const [sizes, setSizes] = useState<Sizes>({ left: 290, right: 370 });
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('rea-pane-widths') ?? 'null');
      if (Number.isFinite(saved?.left) && Number.isFinite(saved?.right)) {
        setSizes({ left: clamp('left', saved.left), right: clamp('right', saved.right) });
      }
    } catch { /* Storage is optional. */ }
  }, []);
  function resize(side: Side, n: number, save: boolean) {
    const next = { ...sizes, [side]: clamp(side, n) };
    setSizes(next);
    if (save) {
      try { localStorage.setItem('rea-pane-widths', JSON.stringify(next)); } catch { /* Session only. */ }
    }
  }
  const style = { '--left-pane': sizes.left + 'px', '--right-pane': sizes.right + 'px' } as CSSProperties;
  return { sizes, resize, style };
}

export function PaneDivider({ side, panes }: { side: Side; panes: ReturnType<typeof usePaneSizes> }) {
  const [min, max, standard] = bounds[side];
  const size = panes.sizes[side];
  const width = (el: HTMLElement, x: number) => {
    const box = el.parentElement!.getBoundingClientRect();
    return Math.round(side === 'left' ? x - box.left : box.right - x);
  };
  return <div className="pane-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={side === 'left' ? 'Sidebar width' : 'Details width'} aria-valuemin={min} aria-valuemax={max}
    aria-valuenow={size} aria-valuetext={size + ' pixels'} title="Drag or use arrow keys to resize. Double-click to reset."
    onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={e => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) panes.resize(side, width(e.currentTarget, e.clientX), false);
    }}
    onPointerUp={e => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) panes.resize(side, width(e.currentTarget, e.clientX), true);
    }}
    onDoubleClick={() => panes.resize(side, standard, true)}
    onKeyDown={e => {
      const step = side === 'left' ? 16 : -16;
      const values: Record<string, number> = { ArrowLeft: size - step, ArrowRight: size + step, Home: min, End: max, Enter: standard };
      if (Object.hasOwn(values, e.key)) {
        e.preventDefault();
        panes.resize(side, values[e.key]!, true);
      }
    }}
  />;
}
