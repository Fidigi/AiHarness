import { useRef, useState } from 'react';

export function useSidebarSize(key: string) {
  const [size, setSize] = useState(() => {
    try { return Number(localStorage.getItem(key)) || undefined; }
    catch { return undefined; }
  });
  return [size, (value?: number) => {
    setSize(value);
    try {
      if (value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch { /* Leave the in-memory preference available. */ }
  }] as const;
}

export function SidebarSeparator({ axis, label, min, max, size, change }: {
  axis: 'x' | 'y'; label: string; min: number; max: number; size: number; change: (size?: number) => void;
}) {
  const drag = useRef<{ pointerId: number; start: number; size: number; applied: number }>(undefined);
  const apply = (value: number, current: number) => {
    const next = Math.max(min, Math.min(max, value));
    // An input against a temporary limit must not replace the preferred size.
    if (next !== current) change(next);
    return next;
  };
  return <div className={`sidebar-size-handle sidebar-size-${axis}`} role="separator" tabIndex={0}
    aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-label={label}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={size}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointerId: event.pointerId, start: axis === 'x' ? event.clientX : event.clientY, size, applied: size };
      event.preventDefault();
    }} onPointerMove={event => {
      const current = drag.current;
      if (current?.pointerId !== event.pointerId) return;
      const delta = axis === 'x' ? event.clientX - current.start : current.start - event.clientY;
      current.applied = apply(current.size + delta, current.applied);
    }} onLostPointerCapture={() => { drag.current = undefined; }} onDoubleClick={() => change()}
    onKeyDown={event => {
      const step = event.shiftKey ? 32 : 12;
      const value = event.key === (axis === 'x' ? 'ArrowRight' : 'ArrowUp') ? size + step
        : event.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowDown') ? size - step
          : event.key === 'Home' ? min : event.key === 'End' ? max : undefined;
      if (value === undefined && event.key !== 'Enter') return;
      event.preventDefault();
      if (value === undefined) change(); else apply(value, size);
    }} />;
}
