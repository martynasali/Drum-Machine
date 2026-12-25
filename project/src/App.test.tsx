import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { Sequencer } from './Player';
import { createSequencerStore } from './store/sequencerStore';

// Drive Tone's clock manually in jsdom. Playwright covers real audio output.
const audio = vi.hoisted(() => ({
  metal: vi.fn(),
  pluck: vi.fn(),
  transport: {
    start: vi.fn(),
    stop: vi.fn(),
    bpm: { value: 0 },
    PPQ: 192,
    immediate: () => 0,
    getTicksAtTime: vi.fn(() => 0),
    scheduleRepeat: vi.fn(() => 1),
    clear: vi.fn(),
  },
  schedule: vi.fn<(draw: () => void, time: number) => void>(),
  tick: vi.fn<(time: number, step: number) => void>(),
}));

vi.mock('tone', () => {
  class Synth {
    dispose = vi.fn();
    connect() {
      return this;
    }
  }

  return {
    PanVol: class {
      pan = { linearRampTo: vi.fn() };
      volume = { linearRampTo: vi.fn() };
      dispose = vi.fn();
      toDestination() {
        return this;
      }
    },
    MembraneSynth: Synth,
    MetalSynth: class extends Synth {
      triggerAttackRelease = audio.metal;
    },
    PluckSynth: class extends Synth {
      triggerAttackRelease = audio.pluck;
    },
    start: vi.fn().mockResolvedValue(undefined),
    getDraw: () => ({ schedule: audio.schedule }),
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

beforeEach(() => {
  vi.clearAllMocks();
  audio.transport.getTicksAtTime.mockReturnValue(0);
});

test('renders four 16-step tracks and toggles a beat independently', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  const rows = screen.getAllByRole('group', { name: /^Track \d+$/ });
  expect(rows).toHaveLength(4);
  const pads = rows.flatMap((row) => {
    const buttons = within(row).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(
      Array.from({ length: 16 }, (_, index) => String(index + 1)),
    );
    return buttons;
  });

  fireEvent.click(pads[0]);
  expect(
    pads.filter((pad) => pad.getAttribute('aria-pressed') === 'true'),
  ).toEqual([pads[0]]);
  fireEvent.click(pads[0]);
  for (const pad of pads) expect(pad).toHaveAttribute('aria-pressed', 'false');
});

test('pitch edits transpose the metal and pluck voices independently', async () => {
  render(<App />);
  for (const track of [3, 4]) {
    const row = screen.getByRole('group', { name: `Track ${track}` });
    fireEvent.click(within(row).getByRole('button', { name: '1' }));
  }
  fireEvent.change(screen.getByRole('slider', { name: 'Track 3 pitch' }), {
    target: { value: '2.25' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(audio.transport.start).toHaveBeenCalledOnce());

  // Hz for C3 raised 225 cents and unmodified C2.
  audio.tick(1, 0);
  expect(audio.metal).toHaveBeenCalledWith(
    expect.closeTo(148.96811, 4),
    0.3,
    1,
  );
  expect(audio.pluck).toHaveBeenCalledWith(expect.closeTo(65.40639, 4), 0.3, 1);

  fireEvent.change(screen.getByRole('slider', { name: 'Track 4 pitch' }), {
    target: { value: '-0.5' },
  });
  fireEvent.change(screen.getByLabelText('Beats per Minute'), {
    target: { value: '120' },
  });
  expect(audio.transport.bpm.value).toBe(120);
  audio.tick(5, 0);
  expect(audio.metal).toHaveBeenCalledWith(
    expect.closeTo(148.96811, 4),
    0.3,
    5,
  );
  expect(audio.pluck).toHaveBeenCalledWith(expect.closeTo(63.5444, 4), 0.3, 5);
  expect(audio.transport.start).toHaveBeenCalledOnce();
});

test('reordering live tracks keeps pads, pitch and audio on the same instrument', async () => {
  const store = createSequencerStore();
  const { unmount } = render(<Sequencer store={store} />);
  const pad = (row: number) =>
    within(screen.getByRole('group', { name: `Track ${row}` })).getByRole(
      'button',
      { name: '1' },
    );
  fireEvent.click(pad(4));
  fireEvent.change(screen.getByRole('slider', { name: 'Track 4 pitch' }), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(audio.transport.start).toHaveBeenCalledOnce());

  act(() =>
    store.setState(({ tracks }) => ({ tracks: [...tracks].reverse() })),
  );
  expect(pad(1)).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('slider', { name: 'Track 1 pitch' })).toHaveValue(
    '2',
  );
  audio.tick(1, 0);
  expect(audio.pluck).toHaveBeenCalledWith(expect.closeTo(73.41619, 4), 0.3, 1);

  fireEvent.click(pad(1));
  fireEvent.click(pad(2));
  audio.tick(2, 0);
  expect(audio.pluck).toHaveBeenCalledOnce();
  expect(audio.metal).toHaveBeenCalledWith(
    expect.closeTo(130.81278, 4),
    0.3,
    2,
  );
  expect(audio.transport.start).toHaveBeenCalledOnce();
  unmount();
  expect(audio.transport.stop).toHaveBeenCalledOnce();
});

test('numeric controls follow external store edits after typing', () => {
  const store = createSequencerStore();
  render(<Sequencer store={store} />);
  const tempo = screen.getByLabelText('Beats per Minute');
  const pitch = screen.getByRole('textbox', { name: 'Track 1 pitch value' });
  fireEvent.change(tempo, { target: { value: '128' } });
  fireEvent.focus(pitch);
  fireEvent.change(pitch, { target: { value: '-3.17' } });
  fireEvent.blur(pitch);
  expect(store.getState().tracks[0].pitch).toBe(-3.17);
  const { tracks, setTempo, setPitch } = store.getState();
  act(() => {
    setTempo(160);
    setPitch(tracks[0].id, 4);
  });
  expect(tempo).toHaveValue(160);
  expect(pitch).toHaveValue('+4 st');
  fireEvent.focus(pitch);
  fireEvent.change(pitch, { target: { value: '' } });
  expect(pitch).toHaveValue('');
  fireEvent.blur(pitch);
  expect(pitch).toHaveValue('+4 st');
});

test('the playhead follows scheduled hits and rests without moving focus or changing selection', async () => {
  render(<App />);
  const rows = screen.getAllByRole('group', { name: /^Track \d+$/ });
  const pad = within(rows[2]).getByRole('button', { name: '1' });
  fireEvent.click(pad);
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(audio.transport.start).toHaveBeenCalledOnce());
  pad.focus();

  const current = () => screen.queryAllByRole('button', { current: 'step' });
  audio.tick(1, 0);
  expect(current()).toHaveLength(0);
  expect(audio.schedule).toHaveBeenCalledOnce();
  act(() => audio.schedule.mock.calls[0][0]());
  for (const row of rows) {
    expect(
      within(row).getByRole('button', { current: 'step' }),
    ).toHaveTextContent(/^1$/);
  }
  expect(current()[2]).toBe(pad);

  audio.tick(1.3, 1);
  act(() => audio.schedule.mock.calls[1][0]());
  for (const row of rows) {
    const rest = within(row).getByRole('button', { current: 'step' });
    expect(rest).toHaveTextContent(/^2$/);
    expect(rest).toHaveAttribute('aria-pressed', 'false');
  }
  expect(pad).toHaveFocus();
  expect(pad).toHaveAttribute('aria-pressed', 'true');

  audio.tick(1.6, 2);
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(current()).toHaveLength(0);
  act(() => audio.schedule.mock.calls[2][0]());
  expect(current()).toHaveLength(0);
  expect(pad).toHaveAttribute('aria-pressed', 'true');
});

test('recording captures three independent knob lanes and Stop disarms the next take', async () => {
  const store = createSequencerStore();
  render(<Sequencer store={store} />);
  const record = screen.getByRole('button', { name: 'Record' });
  fireEvent.click(record);
  expect(record).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Play' }));
  await waitFor(() => expect(audio.transport.start).toHaveBeenCalledOnce());
  const volume = screen.getByRole('slider', { name: 'Track 1 volume' });
  const pan = screen.getByRole('slider', { name: 'Track 1 pan' });
  const pitch = screen.getByRole('slider', { name: 'Track 1 pitch' });
  audio.tick(0, 0);
  act(() => audio.schedule.mock.calls[0][0]());
  audio.transport.getTicksAtTime.mockReturnValue(192);
  // A second key press or drag event can arrive before the next animation frame.
  fireEvent.change(volume, { target: { value: '-17' } });
  expect(volume).toHaveValue('-17');
  fireEvent.change(volume, { target: { value: '-18' } });
  expect(volume).toHaveValue('-18');
  fireEvent.change(pan, { target: { value: '0.75' } });
  fireEvent.change(pitch, { target: { value: '-3.17' } });
  fireEvent.click(record);
  expect(record).toHaveAttribute('aria-pressed', 'false');
  const recorded = store.getState().tracks[0].automation;
  expect(recorded.volumeDb?.at(-1)).toEqual({ tick: 48, value: -18 });
  expect(recorded.pan?.at(-1)).toEqual({ tick: 48, value: 0.75 });
  expect(recorded.pitch?.at(-1)).toEqual({ tick: 48, value: -3.17 });
  expect(store.getState().tracks[1].automation).toEqual({});

  // Move the audio clock across the loop boundary, then back to the edits.
  const checkFrame = (ticks: number, levels: string[]) => {
    audio.transport.getTicksAtTime.mockReturnValue(ticks);
    return waitFor(() => {
      expect(volume).toHaveValue(levels[0]);
      expect(pan).toHaveValue(levels[1]);
      expect(pitch).toHaveValue(levels[2]);
    });
  };
  await checkFrame(192, ['-18', '0.75', '-3.17']);
  await checkFrame(1536, ['0', '0', '0']);
  await checkFrame(1728, ['-18', '0.75', '-3.17']);
  fireEvent.click(
    screen.getByRole('button', { name: 'Clear Track 1 volume automation' }),
  );
  expect(store.getState().tracks[0].automation).toEqual({
    pan: recorded.pan,
    pitch: recorded.pitch,
  });
  fireEvent.click(record);
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(record).toHaveAttribute('aria-pressed', 'false');
  expect(store.getState().tracks[0].automation.pan).toEqual(recorded.pan);
});
