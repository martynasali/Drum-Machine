import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { useKnobDrag } from './useKnobDrag';

function Pan() {
  const [value, setValue] = useState(0);
  const drag = useKnobDrag(value, -1, 1, 0.01, setValue);
  return (
    <input
      type="range"
      min={-1}
      max={1}
      step={0.01}
      value={value}
      onChange={(event) => setValue(event.currentTarget.valueAsNumber)}
      {...drag}
    />
  );
}

test('capture tracks only the active pointer and handles interrupted drags', () => {
  render(<Pan />);
  const knob = screen.getByRole('slider');
  knob.setPointerCapture = vi.fn();
  const pointer = (pointerId: number, clientY: number, shiftKey = false) => ({
    pointerId,
    clientY,
    shiftKey,
    button: 0,
  });

  fireEvent.pointerDown(knob, pointer(1, 200));
  expect(knob.setPointerCapture).toHaveBeenCalledWith(1);
  expect(knob).toHaveFocus();
  fireEvent.pointerMove(knob, pointer(2, 0));
  expect(knob).toHaveValue('0');
  fireEvent.pointerMove(knob, pointer(1, 160));
  expect(knob).toHaveValue('0.5');
  fireEvent.pointerMove(knob, pointer(1, 120, true));
  expect(knob).toHaveValue('0.55');
  fireEvent.pointerCancel(knob, pointer(1, 120));
  fireEvent.pointerMove(knob, pointer(1, 50));
  expect(knob).toHaveValue('0.55');

  fireEvent.pointerDown(knob, pointer(3, 250));
  fireEvent.pointerMove(knob, pointer(3, 0));
  expect(knob).toHaveValue('1');
  fireEvent.pointerMove(knob, pointer(3, 8));
  expect(knob).toHaveValue('0.9');
  fireEvent.lostPointerCapture(knob, pointer(3, 8));
  fireEvent.pointerMove(knob, pointer(3, 80));
  expect(knob).toHaveValue('0.9');
});

test('prevents a native touch tap from overriding the vertical gesture', () => {
  render(<Pan />);
  expect(fireEvent.touchStart(screen.getByRole('slider'))).toBe(false);
});
