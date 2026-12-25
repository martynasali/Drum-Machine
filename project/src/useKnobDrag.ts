import { useRef, type PointerEvent } from 'react';

const travelPixels = 200;

type Drag = {
  pointerId: number;
  y: number;
  current?: number;
  remainder: number;
  fine?: boolean;
};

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
  mode: 'pitch' | 'log' | 'linear' = 'linear',
) {
  const pitch = mode === 'pitch';
  const drag = useRef<Drag | null>(null);

  function onPointerDown(event: PointerEvent<HTMLInputElement>) {
    if (event.button !== 0) return;
    // Suppress the range input's native horizontal jump to the click position.
    event.preventDefault();
    if (drag.current) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      y: event.clientY,
      remainder: 0,
    };
  }

  function onPointerMove(event: PointerEvent<HTMLInputElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;

    // Focusing the knob can commit a pending readout edit. Read the value on first move.
    active.current ??= value;
    if (mode === 'log') {
      // Retain fractional Hz in the gesture even though the readout uses integers.
      const distance = (active.y - event.clientY) / (event.shiftKey ? 10 : 1);
      active.y = event.clientY;
      active.current = Math.min(
        max,
        Math.max(
          min,
          active.current * (max / min) ** (distance / travelPixels),
        ),
      );
      const next = Math.round(active.current);
      if (next !== value) onChange(next);
      return;
    }
    // Keep the existing tuning offset when switching between semitones and cents.
    if (pitch && active.fine !== event.shiftKey) active.remainder = 0;
    active.fine = event.shiftKey;
    const increment = pitch && !event.shiftKey ? 1 : step;
    const perPixel = event.shiftKey
      ? pitch
        ? step
        : (max - min) / travelPixels / 10
      : (max - min) / travelPixels;
    const delta = active.remainder + (active.y - event.clientY) * perPixel;
    active.y = event.clientY;
    const change = Math.round(delta / increment) * increment;
    const next = Math.max(
      min,
      Math.min(max, Number((active.current + change).toFixed(10))),
    );
    // Retain small inward movements at the limits, discard outward overshoot.
    const atLimit = (next === min && delta < 0) || (next === max && delta > 0);
    active.remainder = atLimit ? 0 : delta - change;
    active.current = next;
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
