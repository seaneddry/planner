import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { Icon } from './Icon';
import { moveTo } from '../lib/packing';

interface Drag {
  from: number;
  to: number;
  dy: number;
}

interface Props<T> {
  items: T[];
  label: (item: T) => string;
  onReorder: (items: T[]) => void;
  /** Draws one row. Put `handle` inside it: that is the part you drag. */
  children: (item: T, handle: ReactNode) => ReactNode;
}

const EDGE = 110;

/**
 * Rows you put in order by dragging a handle (finger or mouse), or with the arrow keys on it.
 * Rows only shift visually while dragging; the new order is reported once, on release.
 */
export function SortableRows<T extends { id: string }>({ items, label, onReorder, children }: Props<T>) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<((commit: boolean) => void) | null>(null);

  useEffect(() => () => stop.current?.(false), []);

  function start(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (e.button !== 0 || stop.current || !box.current) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const pointer = e.pointerId;
    handle.setPointerCapture(pointer);
    const rects = [...box.current.children].map((c) => c.getBoundingClientRect());
    const startY = e.clientY;
    const startScroll = window.scrollY;
    let y = startY;
    let frame = 0;
    let now: Drag = { from, to: from, dy: 0 };

    const update = () => {
      const lowest = rects[0].top - rects[from].top;
      const highest = rects[rects.length - 1].bottom - rects[from].bottom;
      const dy = Math.max(lowest, Math.min(highest, y - startY + window.scrollY - startScroll));
      const top = rects[from].top + dy;
      const bottom = rects[from].bottom + dy;
      let to = from;
      rects.forEach((r, i) => {
        const middle = r.top + r.height / 2;
        if (i > from && bottom > middle) to = i;
        if (i < from && top < middle) to = Math.min(to, i);
      });
      now = { from, to, dy };
      setDrag(now);
    };
    // Long lists: keep scrolling while the finger is near the top or bottom of the screen.
    const tick = () => {
      const step = y < EDGE ? (y - EDGE) / 8 : y > window.innerHeight - EDGE ? (y - window.innerHeight + EDGE) / 8 : 0;
      if (step && y !== startY) {
        const before = window.scrollY;
        window.scrollBy({ top: step, behavior: 'instant' });
        if (window.scrollY !== before) update();
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      y = ev.clientY;
      update();
    };
    const up = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && stop.current?.(true);
    const cancel = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && stop.current?.(false);

    stop.current = (commit) => {
      stop.current = null;
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', cancel);
      setDrag(null);
      if (commit && now.to !== from) onReorder(moveTo(items, from, now.to));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', cancel);
    setDrag(now);
    frame = requestAnimationFrame(tick);
  }

  function key(e: KeyboardEvent, i: number) {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
    if (to < 0 || to >= items.length || drag) return;
    e.preventDefault();
    onReorder(moveTo(items, i, to));
  }

  /** How far a row moves aside: by the height of the dragged row. */
  function shift(i: number): string | undefined {
    if (!drag) return undefined;
    if (i === drag.from) return `translateY(${drag.dy}px)`;
    if (i > drag.from && i <= drag.to) return 'translateY(calc(-1 * var(--drag-height)))';
    if (i < drag.from && i >= drag.to) return 'translateY(var(--drag-height))';
    return undefined;
  }

  const height = drag ? (box.current?.children[drag.from] as HTMLElement | undefined)?.offsetHeight : undefined;

  return (
    <div ref={box} className={`sortable ${drag ? 'is-sorting' : ''}`} style={{ ['--drag-height' as string]: `${height ?? 0}px` }}>
      {items.map((item, i) => (
        <div key={item.id} className={`sortable-row ${drag?.from === i ? 'is-dragged' : ''}`} style={{ transform: shift(i) }}>
          {children(
            item,
            <button
              className="drag-handle"
              onPointerDown={(e) => start(e, i)}
              onKeyDown={(e) => key(e, i)}
              aria-label={`Move ${label(item)}. Drag, or use the up and down arrow keys`}
            >
              <Icon name="grip" size={18} />
            </button>,
          )}
        </div>
      ))}
    </div>
  );
}
