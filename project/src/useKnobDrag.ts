import { useRef, type PointerEvent } from 'react';

const travelPixels = 160;

type Drag = { pointerId: number; y: number; raw?: number };

// Native range controls also respond directly to touchstart. React delegates
// that event to a passive listener, so cancel it on the input itself.
function preventNativeTouch(input: HTMLInputElement | null) {
  if (!input) return;
  const prevent = (event: TouchEvent) => event.preventDefault();
  input.addEventListener('touchstart', prevent, { passive: false });
  return () => input.removeEventListener('touchstart', prevent);
}

export function useKnobDrag(
  value: number,
  min: number,
  max: number,
  step: number,
  onChange: (value: number) => void,
) {
  const drag = useRef<Drag | null>(null);

  function onPointerDown(event: PointerEvent<HTMLInputElement>) {
    if (event.button !== 0) return;
    // Suppress the range input's native horizontal jump to the click position.
    event.preventDefault();
    if (drag.current) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, y: event.clientY };
  }

  function onPointerMove(event: PointerEvent<HTMLInputElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;

    // Focusing the knob can commit a pending readout edit. Read the value on first move.
    active.raw ??= value;
    // Keep fractional movement between events so Shift can change mid-drag.
    const delta = (active.y - event.clientY) / (event.shiftKey ? 10 : 1);
    active.y = event.clientY;
    active.raw = Math.max(
      min,
      Math.min(max, active.raw + (delta * (max - min)) / travelPixels),
    );
    const steps = Math.round((active.raw - min) / step);
    const next = Number((min + steps * step).toFixed(10));
    if (next !== value) onChange(next);
  }

  function endDrag(event: PointerEvent<HTMLInputElement>) {
    // The browser releases pointer capture on pointerup and pointercancel.
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  return {
    ref: preventNativeTouch,
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  };
}
