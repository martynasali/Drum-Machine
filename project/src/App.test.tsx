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
import {
  createSequencerStore,
  defaultDesign,
  type SoundDesign,
} from './store/sequencerStore';

// Drive Tone's clock manually in jsdom. Playwright covers real audio output.
const audio = vi.hoisted(() => ({
  hit: vi.fn(),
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

vi.mock('./audio/DrumVoice', () => ({
  DrumVoice: class {
    constructor(private instrument: string) {}
    connect() {
      return this;
    }
    trigger(
      time: number,
      pitch: number,
      tone: number,
      decay: number,
      design: SoundDesign,
    ) {
      audio.hit(this.instrument, time, pitch, tone, decay, design);
    }
    choke = vi.fn();
    dispose = vi.fn();
  },
}));

vi.mock('tone', () => {
  return {
    WaveShaper: class {
      toDestination() {
        return this;
      }
      dispose = vi.fn();
    },
    PanVol: class {
      pan = { linearRampTo: vi.fn() };
      volume = { linearRampTo: vi.fn() };
      dispose = vi.fn();
      connect() {
        return this;
      }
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

// jsdom does not implement native dialog open/close yet.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  audio.transport.getTicksAtTime.mockReturnValue(0);
});

test('renders eight 16-step tracks and toggles a beat independently', () => {
  render(<App />);
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  const rows = screen.getAllByRole('group', { name: /^Track \d+$/ });
  expect(rows).toHaveLength(8);
  const pads = rows.flatMap((row) => {
    const buttons = within(row).getAllByRole('button', { name: /^\d+$/ });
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

test('previews each synth with its own sound controls without starting or editing the pattern', async () => {
  const store = createSequencerStore();
  render(<Sequencer store={store} />);
  const edits = screen.getAllByRole('button', { name: /^Edit / });
  const names = [
    'Kick',
    'Snare',
    'Clap',
    'Closed hat',
    'Open hat',
    'Tom',
    'Rimshot',
    'Percussion',
  ];
  expect(edits).toHaveLength(names.length);
  expect(audio.hit).not.toHaveBeenCalled();
  for (const [index, edit] of edits.entries()) {
    expect(edit).toHaveAccessibleName('Edit ' + names[index]);
    fireEvent.click(edit);
    const dialog = within(screen.getByRole('dialog', { name: names[index] }));
    const control = (name: string) =>
      dialog.getByRole('slider', { name: 'Track ' + (index + 1) + ' ' + name });
    const oscillator = dialog.queryByRole('combobox', { name: /oscillator/i });
    if (names[index] === 'Clap') expect(oscillator).toBeNull();
    else expect(oscillator).toHaveValue('0');
    expect(control('tone')).toHaveValue('50');
    expect(control('decay')).toHaveValue('50');
    if (index === 0) {
      fireEvent.change(dialog.getByRole('combobox', { name: /filter/i }), {
        target: { value: '2' },
      });
      fireEvent.change(control('attack'), { target: { value: '27' } });
      fireEvent.change(control('tone'), { target: { value: '71' } });
      fireEvent.change(control('decay'), { target: { value: '22' } });
    }
    const tracks = store.getState().tracks;
    await act(async () => {
      fireEvent.click(
        dialog.getByRole('button', { name: 'Preview ' + names[index] }),
      );
    });
    expect(audio.hit).toHaveBeenLastCalledWith(
      tracks[index].instrument,
      expect.any(Number),
      0,
      index === 0 ? 71 : 50,
      index === 0 ? 22 : 50,
      index === 0
        ? { ...defaultDesign, attack: 27, filterType: 2 }
        : defaultDesign,
    );
    expect(store.getState().tracks).toBe(tracks);
    fireEvent.click(dialog.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }
  expect(audio.hit).toHaveBeenCalledTimes(8);
  expect(audio.transport.start).not.toHaveBeenCalled();
});

test('preview respects mute and solo while the editor is open', () => {
  const store = createSequencerStore();
  render(<Sequencer store={store} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Kick' }));
  const preview = screen.getByRole('button', { name: 'Preview Kick' });
  const { toggleMute, toggleSolo } = store.getState();
  act(() => toggleSolo('snare'));
  expect(preview).toBeDisabled();
  act(() => toggleSolo('kick'));
  expect(preview).toBeEnabled();
  act(() => toggleMute('kick'));
  expect(preview).toBeDisabled();
});

test('pitch edits transpose the clap and closed hat independently', async () => {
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

  audio.tick(1, 0);
  expect(audio.hit).toHaveBeenCalledWith(
    'clap',
    1,
    2.25,
    50,
    50,
    defaultDesign,
  );
  expect(audio.hit).toHaveBeenCalledWith(
    'closedHat',
    1,
    0,
    50,
    50,
    defaultDesign,
  );

  fireEvent.change(screen.getByRole('slider', { name: 'Track 4 pitch' }), {
    target: { value: '-0.5' },
  });
  fireEvent.change(screen.getByLabelText('Beats per Minute'), {
    target: { value: '120' },
  });
  expect(audio.transport.bpm.value).toBe(120);
  audio.tick(5, 0);
  expect(audio.hit).toHaveBeenCalledWith(
    'clap',
    5,
    2.25,
    50,
    50,
    defaultDesign,
  );
  expect(audio.hit).toHaveBeenCalledWith(
    'closedHat',
    5,
    -0.5,
    50,
    50,
    defaultDesign,
  );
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
  fireEvent.click(pad(8));
  fireEvent.change(screen.getByRole('slider', { name: 'Track 8 pitch' }), {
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
  expect(audio.hit).toHaveBeenCalledWith(
    'percussion',
    1,
    2,
    50,
    50,
    defaultDesign,
  );

  fireEvent.click(pad(1));
  fireEvent.click(pad(2));
  audio.tick(2, 0);
  expect(audio.hit).toHaveBeenCalledTimes(2);
  expect(audio.hit).toHaveBeenLastCalledWith(
    'rimshot',
    2,
    0,
    50,
    50,
    defaultDesign,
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

test('recording captures independent knob and oscillator lanes and Stop disarms the next take', async () => {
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
  const edit = screen.getByRole('button', { name: 'Edit Kick' });
  fireEvent.click(edit);
  const editor = within(screen.getByRole('dialog'));
  fireEvent.change(editor.getByRole('slider', { name: 'Track 1 pitch' }), {
    target: { value: '-3.17' },
  });
  const tone = editor.getByRole('slider', { name: 'Track 1 tone' });
  const decay = editor.getByRole('slider', { name: 'Track 1 decay' });
  fireEvent.change(
    editor.getByRole('combobox', { name: 'Track 1 oscillator' }),
    { target: { value: '3' } },
  );
  fireEvent.change(tone, { target: { value: '21' } });
  fireEvent.change(decay, { target: { value: '93' } });
  fireEvent.click(editor.getByRole('button', { name: 'Done' }));
  fireEvent.click(record);
  expect(record).toHaveAttribute('aria-pressed', 'false');
  const recorded = store.getState().tracks[0].automation;
  expect(recorded.volumeDb?.at(-1)).toEqual({ tick: 48, value: -18 });
  expect(recorded.pan?.at(-1)).toEqual({ tick: 48, value: 0.75 });
  expect(recorded.pitch?.at(-1)).toEqual({ tick: 48, value: -3.17 });
  expect(recorded.shape?.at(-1)).toEqual({ tick: 48, value: 3 });
  expect(recorded.tone?.at(-1)).toEqual({ tick: 48, value: 21 });
  expect(recorded.decay?.at(-1)).toEqual({ tick: 48, value: 93 });
  expect(store.getState().tracks[1].automation).toEqual({});

  // Move the audio clock across the loop boundary, then back to the edits.
  fireEvent.click(edit);
  const playback = within(screen.getByRole('dialog'));
  const replayShape = playback.getByRole('combobox', {
    name: 'Track 1 oscillator',
  });
  const replayTone = playback.getByRole('slider', { name: 'Track 1 tone' });
  const replayDecay = playback.getByRole('slider', { name: 'Track 1 decay' });
  const checkFrame = (ticks: number, levels: string[]) => {
    audio.transport.getTicksAtTime.mockReturnValue(ticks);
    return waitFor(() => {
      expect(volume).toHaveValue(levels[0]);
      expect(pan).toHaveValue(levels[1]);
      expect(pitch).toHaveValue(levels[2]);
      expect(replayTone).toHaveValue(levels[3]);
      expect(replayDecay).toHaveValue(levels[4]);
      expect(replayShape).toHaveValue(levels[5]);
    });
  };
  await checkFrame(192, ['-18', '0.75', '-3.17', '21', '93', '3']);
  await checkFrame(1536, ['0', '0', '0', '50', '50', '0']);
  await checkFrame(1728, ['-18', '0.75', '-3.17', '21', '93', '3']);
  fireEvent.click(playback.getByRole('button', { name: 'Done' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Clear Track 1 volume automation' }),
  );
  expect(store.getState().tracks[0].automation).toEqual({
    pan: recorded.pan,
    pitch: recorded.pitch,
    tone: recorded.tone,
    decay: recorded.decay,
    shape: recorded.shape,
  });
  fireEvent.click(record);
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(record).toHaveAttribute('aria-pressed', 'false');
  expect(store.getState().tracks[0].automation.pan).toEqual(recorded.pan);
});
