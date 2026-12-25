import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';

// Drive Tone's clock manually in jsdom. Playwright covers real audio output.
const audio = vi.hoisted(() => ({
  metal: vi.fn(),
  pluck: vi.fn(),
  transport: { start: vi.fn(), stop: vi.fn(), bpm: { value: 0 } },
  tick: vi.fn<(time: number, step: number) => void>(),
}));

vi.mock('tone', () => {
  class Synth {
    dispose = vi.fn();
    toDestination() {
      return this;
    }
  }

  return {
    MembraneSynth: Synth,
    MetalSynth: class extends Synth {
      triggerAttackRelease = audio.metal;
    },
    PluckSynth: class extends Synth {
      triggerAttackRelease = audio.pluck;
    },
    start: vi.fn().mockResolvedValue(undefined),
    getTransport: () => audio.transport,
    Sequence: class {
      constructor(callback: (time: number, step: number) => void) {
        audio.tick.mockImplementation(callback);
      }
      start() {
        return this;
      }
      dispose = vi.fn();
    },
  };
});

test('renders four 16-step tracks and toggles a beat independently', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  for (let step = 1; step <= 16; step++) {
    expect(screen.getAllByText(String(step))).toHaveLength(4);
  }

  const track = screen.getByRole('group', { name: 'Track 1' });
  const firstStep = within(track).getByRole('button', { name: '1' });
  fireEvent.click(firstStep);
  expect(firstStep).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
  fireEvent.click(firstStep);
  expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(64);
});

test('octave edits transpose the metal and pluck voices independently', async () => {
  render(<App />);
  for (const track of [3, 4]) {
    const row = screen.getByRole('group', { name: `Track ${track}` });
    fireEvent.click(within(row).getByRole('button', { name: '1' }));
  }
  fireEvent.change(screen.getByLabelText('Octave 3'), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(audio.transport.start).toHaveBeenCalledOnce());

  audio.tick(1, 0);
  expect(audio.metal).toHaveBeenCalledWith('C4', 0.3, 1);
  expect(audio.pluck).toHaveBeenCalledWith('C2', 0.3, 1);

  fireEvent.change(screen.getByLabelText('Octave 4'), {
    target: { value: '0' },
  });
  fireEvent.change(screen.getByLabelText('Beats per Minute'), {
    target: { value: '120' },
  });
  expect(audio.transport.bpm.value).toBe(120);
  audio.tick(5, 0);
  expect(audio.metal).toHaveBeenCalledWith('C4', 0.3, 5);
  expect(audio.pluck).toHaveBeenCalledWith('C1', 0.3, 5);
  expect(audio.transport.start).toHaveBeenCalledOnce();
});
