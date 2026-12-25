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
    octave: screen.getByRole('slider', { name: name('octave') }),
    pan: screen.getByRole('slider', { name: name('pan') }),
    mute: screen.getByRole('button', { name: name('mute') }),
    solo: screen.getByRole('button', { name: name('solo') }),
  };
}

test('each track starts at unity gain, centered and neither muted nor soloed', () => {
  render(<App />);
  for (const row of [1, 2, 3, 4]) {
    const { volume, pan, octave, mute, solo } = controls(row);
    expect(volume).toHaveValue('0');
    expect(octave).toHaveValue('1');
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
  const moved = controls(4);
  expect(moved.volume).toHaveValue('-12');
  expect(moved.pan).toHaveValue('1');
  expect(moved.mute).toHaveAttribute('aria-pressed', 'true');
  expect(moved.solo).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(moved.solo);
  expect(store.getState().tracks[3]).toMatchObject({ mute: true, solo: false });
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
  fireEvent.change(input, { target: { value: '-13' } });
  fireEvent.blur(input);
  expect(volume).toHaveValue('-13');
  const balance = screen.getByRole('textbox', { name: 'Track 1 pan value' });
  fireEvent.focus(balance);
  fireEvent.change(balance, { target: { value: '-35' } });
  fireEvent.blur(balance);
  expect(pan).toHaveValue('-0.35');
  expect(balance).toHaveValue('L35');
  fireEvent.focus(balance);
  fireEvent.change(balance, { target: { value: '75' } });
  fireEvent.keyDown(balance, { key: 'Escape' });
  fireEvent.blur(balance);
  expect(pan).toHaveValue('-0.35');
});

test('octave rotates in whole octaves and double-click restores the original pitch', () => {
  render(<App />);
  const { octave } = controls(1);
  expect(octave).toHaveAttribute('min', '0');
  expect(octave).toHaveAttribute('max', '5');
  expect(octave).toHaveAttribute('step', '1');
  const pointer = octave.closest('.knob')?.querySelector('[data-pointer]');
  const initial = pointer?.getAttribute('transform');
  fireEvent.change(octave, { target: { value: '4' } });
  expect(pointer).not.toHaveAttribute('transform', initial);
  fireEvent.doubleClick(octave);
  expect(octave).toHaveValue('1');
  expect(pointer).toHaveAttribute('transform', initial);
});
