import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';
import { Sequencer } from './Player';
import { createSequencerStore } from './store/sequencerStore';

vi.mock('./audio/AudioEngine', () => ({ AudioEngine: class {} }));

function controls(row: number) {
  const name = (control: string) =>
    new RegExp(`^Track ${row} ${control}$`, 'i');
  return {
    volume: screen.getByRole('slider', { name: name('volume') }),
    pitch: screen.getByRole('slider', { name: name('pitch') }),
    pan: screen.getByRole('slider', { name: name('pan') }),
    mute: screen.getByRole('button', { name: name('mute') }),
    solo: screen.getByRole('button', { name: name('solo') }),
  };
}

test('each track starts at unity gain, centered and neither muted nor soloed', () => {
  render(<App />);
  for (let row = 1; row <= 8; row++) {
    const { volume, pan, pitch, mute, solo } = controls(row);
    expect(volume).toHaveValue('0');
    expect(pitch).toHaveValue('0');
    expect(pan).toHaveValue('0');
    expect(mute).toHaveAttribute('aria-pressed', 'false');
    expect(solo).toHaveAttribute('aria-pressed', 'false');
  }
});

test('mixer edits follow track IDs through reordering and reflect store updates', () => {
  const store = createSequencerStore();
  render(<Sequencer store={store} />);
  const { tracks, setPan } = store.getState();
  const first = controls(1);
  fireEvent.change(first.volume, { target: { value: '-12' } });
  fireEvent.change(first.pan, { target: { value: '-0.5' } });
  fireEvent.click(first.mute);
  fireEvent.click(first.solo);
  fireEvent.click(controls(2).solo);
  expect(store.getState().tracks[0]).toMatchObject({
    volumeDb: -12,
    pan: -0.5,
    mute: true,
    solo: true,
  });
  expect(store.getState().tracks[1]).toEqual({ ...tracks[1], solo: true });

  act(() => {
    store.setState(({ tracks }) => ({ tracks: [...tracks].reverse() }));
    setPan(tracks[0].id, 1);
  });
  const moved = controls(8);
  expect(moved.volume).toHaveValue('-12');
  expect(moved.pan).toHaveValue('1');
  expect(moved.mute).toHaveAttribute('aria-pressed', 'true');
  expect(moved.solo).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(moved.solo);
  expect(store.getState().tracks[7]).toMatchObject({ mute: true, solo: false });
});

test('the pan indicator rotates with the value and resets to center', () => {
  render(<App />);
  const { pan } = controls(1);
  const indicator = pan.closest('.knob')?.querySelector('[data-pointer]');
  expect(indicator).toHaveAttribute('transform', 'rotate(0)');
  fireEvent.change(pan, { target: { value: '1' } });
  expect(indicator).toHaveAttribute('transform', 'rotate(140)');
  fireEvent.doubleClick(pan);
  expect(pan).toHaveValue('0');
  expect(indicator).toHaveAttribute('transform', 'rotate(0)');
});

test('enter exact knob values or cancel the edit', () => {
  render(<App />);
  const { volume, pan } = controls(1);
  const input = screen.getByRole('textbox', { name: 'Track 1 volume value' });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '-13.4' } });
  fireEvent.blur(input);
  expect(volume).toHaveValue('-13.4');
  const balance = screen.getByRole('textbox', { name: 'Track 1 pan value' });
  fireEvent.focus(balance);
  fireEvent.change(balance, { target: { value: '-35.7' } });
  fireEvent.blur(balance);
  expect(pan).toHaveValue('-0.357');
  expect(balance).toHaveValue('L35.7');
  expect(pan).toHaveAttribute('aria-valuetext', 'Left 35.7%');
  fireEvent.focus(balance);
  expect(balance).toHaveValue('-35.7');
  fireEvent.change(balance, { target: { value: '75' } });
  fireEvent.keyDown(balance, { key: 'Escape' });
  fireEvent.blur(balance);
  expect(pan).toHaveValue('-0.357');
});

test('readouts reject extra decimal places and out-of-range pitches', () => {
  render(<App />);
  const { volume, pan, pitch } = controls(1);
  for (const [name, value] of [
    ['volume', '-1.23'],
    ['pan', '12.34'],
    ['pitch', '1.555'],
    ['pitch', '-48.01'],
    ['pitch', '48.01'],
  ]) {
    const input = screen.getByRole('textbox', {
      name: 'Track 1 ' + name + ' value',
    });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }
  expect(volume).toHaveValue('0');
  expect(pan).toHaveValue('0');
  expect(pitch).toHaveValue('0');
});

test('pitch accepts signed cent offsets and double-click restores the original pitch', () => {
  render(<App />);
  const { pitch } = controls(1);
  expect(pitch).toHaveAttribute('min', '-48');
  expect(pitch).toHaveAttribute('max', '48');
  expect(pitch).toHaveAttribute('step', '0.01');
  const pointer = pitch.closest('.knob')?.querySelector('[data-pointer]');
  expect(pointer).toHaveAttribute('transform', 'rotate(0)');
  const input = screen.getByRole('textbox', { name: 'Track 1 pitch value' });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '+4.25' } });
  fireEvent.blur(input);
  expect(pitch).toHaveValue('4.25');
  expect(input).toHaveValue('+4.25 st');
  expect(pitch).toHaveAttribute('aria-valuetext', '+4.25 semitones');
  fireEvent.focus(input);
  expect(input).toHaveValue('4.25');
  fireEvent.blur(input);
  expect(pointer).not.toHaveAttribute('transform', 'rotate(0)');
  fireEvent.doubleClick(pitch);
  expect(pitch).toHaveValue('0');
  expect(pointer).toHaveAttribute('transform', 'rotate(0)');
});

test('slow drags can leave both ends of the pitch range', () => {
  render(<App />);
  const { pitch } = controls(1);
  const indicator = pitch.closest('.knob')?.querySelector('[data-pointer]');
  pitch.setPointerCapture = vi.fn();
  const pointer = (clientY: number) => ({ pointerId: 1, button: 0, clientY });
  fireEvent.pointerDown(pitch, pointer(200));
  fireEvent.pointerMove(pitch, pointer(300));
  expect(pitch).toHaveValue('-48');
  expect(indicator).toHaveAttribute('transform', 'rotate(-140)');
  for (let y = 299; y >= 290; y--) fireEvent.pointerMove(pitch, pointer(y));
  expect(pitch).toHaveValue('-43');
  fireEvent.pointerMove(pitch, pointer(0));
  expect(pitch).toHaveValue('48');
  expect(indicator).toHaveAttribute('transform', 'rotate(140)');
  for (let y = 1; y <= 10; y++) fireEvent.pointerMove(pitch, pointer(y));
  expect(pitch).toHaveValue('43');
});
