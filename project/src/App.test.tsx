import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';

// jsdom has no Web Audio context. Playwright covers real playback.
vi.mock('tone', () => {
  class Synth {
    dispose = vi.fn();
    toDestination() {
      return this;
    }
  }

  return {
    MembraneSynth: Synth,
    MetalSynth: Synth,
    PluckSynth: Synth,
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
