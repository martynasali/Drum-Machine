import { beforeEach, expect, test, vi } from 'vitest';
import { createTracks, defaultDesign } from '../store/sequencerStore';
import { AudioEngine } from './AudioEngine';

const tone = vi.hoisted(() => ({
  draw: vi.fn<(callback: () => void, time: number) => void>(),
  resume: vi.fn<() => Promise<void>>(),
  transport: {
    start: vi.fn(),
    stop: vi.fn(),
    bpm: { value: 0 },
    PPQ: 192,
    immediate: vi.fn(() => 0),
    getTicksAtTime: vi.fn((time: number) => time * 384),
    scheduleRepeat: vi
      .fn<
        (
          tick: (time: number) => void,
          interval: string,
          start: number,
        ) => number
      >()
      .mockReturnValue(12),
    clear: vi.fn(),
  },
  hit: vi.fn(),
  choke: vi.fn(),
  shape: vi.fn<(curve: (sample: number) => number) => void>(),
  disposeWaveShaper: vi.fn(),
  routeToMaster: vi.fn().mockReturnThis(),
  createVoice: vi.fn(),
  connect: vi.fn().mockReturnThis(),
  outputs: vi.fn(
    class {
      pan = { linearRampTo: vi.fn() };
      volume = { linearRampTo: vi.fn() };
      connect = tone.routeToMaster;
      dispose = vi.fn();
    },
  ),
  disposeVoice: vi.fn(),
  disposeSequence: vi.fn(),
  schedule:
    vi.fn<
      (
        tick: (time: number, step: number) => void,
        steps: number[],
        duration: string,
      ) => void
    >(),
}));

vi.mock('./DrumVoice', () => ({
  DrumVoice: class {
    kind: string;
    constructor(kind: string) {
      this.kind = kind;
      tone.createVoice(kind);
    }
    connect = tone.connect;
    trigger = tone.hit;
    choke = tone.choke;
    dispose = tone.disposeVoice;
  },
}));

vi.mock('tone', () => {
  return {
    PanVol: tone.outputs,
    WaveShaper: class {
      constructor(curve: (sample: number) => number) {
        tone.shape(curve);
      }
      toDestination() {
        return this;
      }
      dispose = tone.disposeWaveShaper;
    },
    getDraw: () => ({ schedule: tone.draw }),
    getTransport: () => tone.transport,
    start: tone.resume,
    Sequence: class {
      constructor(...args: Parameters<typeof tone.schedule>) {
        tone.schedule(...args);
      }
      start() {
        return this;
      }
      dispose = tone.disposeSequence;
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  tone.resume.mockResolvedValue(undefined);
  tone.transport.immediate.mockReturnValue(0);
});

test('one eighth-note clock reads live edits and forwards the exact audio time', async () => {
  const pattern = createTracks();
  pattern[0].steps[0] = true;
  const engine = new AudioEngine(pattern, 120);
  await engine.play();
  await engine.play();
  const [tick, steps, duration] = tone.schedule.mock.calls[0];
  expect(steps).toEqual(Array.from({ length: 16 }, (_, i) => i));
  expect(duration).toBe('8n');
  expect(tone.transport.bpm.value).toBe(120);
  tick(0, 0);
  const updated = createTracks();
  updated[3].steps[1] = true;
  updated[3].pitch = 12;
  engine.update(updated, 160);
  tick(0.25, 1);
  tick(0.4375, 2);
  tick(3.0625, 0);
  expect(tone.hit.mock.calls).toEqual([
    [0, 0, 50, 50, defaultDesign],
    [0.25, 12, 50, 50, defaultDesign],
  ]);
  expect(tone.transport.bpm.value).toBe(160);
  expect(tone.schedule).toHaveBeenCalledTimes(1);
  expect(tone.transport.start).toHaveBeenCalledTimes(1);
  expect(tone.transport.stop).not.toHaveBeenCalled();
  engine.stop();
  tick(3.25, 1);
  expect(tone.hit).toHaveBeenCalledTimes(2);
  await engine.play();
  expect(tone.transport.start).toHaveBeenCalledTimes(2);
  engine.dispose();
  engine.dispose();
  expect(tone.transport.stop).toHaveBeenCalledTimes(2);
  expect(tone.disposeSequence).toHaveBeenCalledTimes(1);
  expect(tone.disposeVoice).toHaveBeenCalledTimes(pattern.length);
  expect(tone.routeToMaster).toHaveBeenCalledTimes(pattern.length);
  expect(
    new Set(tone.routeToMaster.mock.calls.map(([master]) => master)).size,
  ).toBe(1);
  expect(tone.disposeWaveShaper).toHaveBeenCalledOnce();
});

test('the master preserves normal levels and rounds peaks symmetrically below full scale', () => {
  const engine = new AudioEngine(createTracks(), 120);
  const [[shape]] = tone.shape.mock.calls;
  const minus12Db = 10 ** (-12 / 20);
  expect(shape(0)).toBe(0);
  expect(shape(0.7)).toBe(0.7);
  expect(shape(0.6 * minus12Db) / shape(0.6)).toBeCloseTo(minus12Db, 6);
  expect(shape(0.9)).toBeGreaterThan(0.7);
  expect(shape(0.9)).toBeLessThan(0.9);
  expect(shape(1)).toBeGreaterThan(shape(0.9));
  expect(shape(1)).toBeLessThanOrEqual(0.98);
  expect(shape(-1)).toBe(-shape(1));
  engine.dispose();
});

test('every step routes the precise pitch and sound settings to its own instrument', async () => {
  const tracks = createTracks();
  const offsets = [-48, 48, -2.37, 0.01, 0, 12.5, 1, -24];
  tracks.forEach((track, i) => {
    track.steps[i] = true;
    track.pitch = offsets[i];
    track.tone = i * 10;
    track.decay = 100 - i * 10;
    track.filterType = i % 3;
    track.resonance = i * 7;
    track.sweepTime = 90 + i;
  });
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tracks.forEach((track, i) => {
    tick(i / 4, i);
    expect(tone.hit.mock.contexts[i]).toMatchObject({ kind: track.instrument });
    expect(tone.hit.mock.calls[i]).toEqual([
      i / 4,
      offsets[i],
      track.tone,
      track.decay,
      {
        ...defaultDesign,
        filterType: i % 3,
        resonance: i * 7,
        sweepTime: 90 + i,
      },
    ]);
  });
  engine.dispose();
});

test('a closed hat cuts the ringing open hat and wins simultaneous hits unless muted', async () => {
  const tracks = createTracks();
  const closed = tracks.find((t) => t.instrument === 'closedHat')!;
  const open = tracks.find((t) => t.instrument === 'openHat')!;
  closed.steps[1] = open.steps[0] = open.steps[1] = true;
  const engine = new AudioEngine([...tracks].reverse(), 120);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(0, 0);
  tick(0.25, 1);
  expect(tone.choke.mock.contexts[0]).toBe(tone.hit.mock.contexts[0]);
  expect(tone.choke).toHaveBeenCalledWith(0.25);
  engine.update(
    tracks.map((track) =>
      track === closed ? { ...track, mute: true } : track,
    ),
    120,
  );
  tick(4.25, 1);
  expect(tone.choke).toHaveBeenCalledOnce();
  expect(tone.hit.mock.contexts).toMatchObject([
    { kind: 'openHat' },
    { kind: 'closedHat' },
    { kind: 'openHat' },
  ]);
  engine.dispose();
});

test('preview unlocks audio and auditions manual settings without starting or editing the sequence', async () => {
  const tracks = createTracks();
  const track = tracks[2];
  track.pitch = 4.25;
  track.tone = 15;
  track.decay = 80;
  track.attack = 14;
  track.cutoff = 870;
  track.automation.cutoff = [{ tick: 24, value: 1450 }];
  const manual = { ...defaultDesign, attack: 14, cutoff: 870 };
  track.automation.pitch = [{ tick: 0, value: 5 }];
  const engine = new AudioEngine(tracks, 120);
  tone.transport.immediate.mockReturnValue(3.2);
  await engine.preview(track.id);
  expect(tone.resume).toHaveBeenCalledOnce();
  expect(tone.transport.start).not.toHaveBeenCalled();
  expect(tone.hit.mock.contexts[0]).toMatchObject({ kind: 'clap' });
  expect(tone.hit.mock.calls).toEqual([[3.2, 4.25, 15, 80, manual]]);
  expect(track.steps.some(Boolean)).toBe(false);
  await engine.play();
  await engine.preview(track.id);
  expect(tone.hit).toHaveBeenLastCalledWith(3.2, 5, 15, 80, {
    ...manual,
    cutoff: 1450,
  });
  expect(tone.transport.start).toHaveBeenCalledOnce();
  engine.dispose();
});

test('stop and dispose cancel pending previews', async () => {
  const tracks = createTracks();
  const engine = new AudioEngine(tracks, 120);
  const a = engine.preview(tracks[0].id);
  engine.stop();
  await a;
  const b = engine.preview(tracks[0].id);
  engine.dispose();
  await b;
  expect(tone.hit).not.toHaveBeenCalled();
});

test('a cancelled preview cannot report an unlock error after a successful retry', async () => {
  const tracks = createTracks();
  const engine = new AudioEngine(tracks, 120);
  tone.resume.mockRejectedValueOnce(new Error('interrupted'));
  const cancelled = engine.preview(tracks[0].id);
  engine.stop();
  await engine.preview(tracks[0].id);
  await expect(cancelled).resolves.toBeUndefined();
  expect(tone.hit).toHaveBeenCalledOnce();
  engine.dispose();
});

test('Stop or disposal cancels a pending Play without a late restart', async () => {
  const engine = new AudioEngine(createTracks(), 100);
  const first = engine.play();
  engine.stop();
  const second = engine.play();
  await first;
  await second;
  expect(tone.transport.start).toHaveBeenCalledTimes(1);
  engine.stop();
  const third = engine.play();
  engine.dispose();
  await third;
  expect(tone.transport.start).toHaveBeenCalledTimes(1);
});

test('audio unlock failure permits retry', async () => {
  const engine = new AudioEngine(createTracks(), 100);
  tone.resume.mockRejectedValueOnce(new Error('blocked'));
  await expect(engine.play()).rejects.toThrow('blocked');
  await engine.play();
  expect(tone.transport.start).toHaveBeenCalledTimes(1);
  engine.dispose();
});

test('a cancelled audio unlock cannot report a stale error after retry', async () => {
  const engine = new AudioEngine(createTracks(), 100);
  tone.resume.mockRejectedValueOnce(new Error('interrupted'));
  const cancelled = engine.play();
  engine.stop();
  await engine.play();
  await expect(cancelled).resolves.toBeUndefined();
  engine.dispose();
});

test('reordering tracks and changing tempo preserve each voice and pitch', async () => {
  const tracks = createTracks();
  tracks[0].steps[0] = tracks[1].steps[1] = true;
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(0, 0);
  tick(0.25, 1);
  const [first, second] = tone.hit.mock.contexts;
  expect(first).not.toBe(second);

  engine.update([...tracks].reverse(), 160);
  tick(4, 0);
  tick(4.1875, 1);
  expect(tone.hit.mock.contexts[2]).toBe(first);
  expect(tone.hit.mock.contexts[3]).toBe(second);
  expect(tone.hit.mock.calls.slice(2)).toEqual([
    [4, 0, 50, 50, defaultDesign],
    [4.1875, 0, 50, 50, defaultDesign],
  ]);
  expect(tone.disposeVoice).not.toHaveBeenCalled();
  engine.dispose();
});

test('only replaced or removed instruments are disposed during a live edit', async () => {
  const tracks = createTracks();
  const engine = new AudioEngine(tracks, 120);
  tracks[0].steps[0] = true;
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(0, 0);
  engine.update(
    [{ ...tracks[0], instrument: 'tom', pitch: 7 }, tracks[1], tracks[2]],
    120,
  );
  expect(tone.disposeVoice).toHaveBeenCalledTimes(tracks.length - 2);
  expect(tone.disposeVoice.mock.contexts).toContain(tone.hit.mock.contexts[0]);
  tick(4, 0);
  expect(tone.hit.mock.contexts[1]).toMatchObject({ kind: 'tom' });
  expect(tone.hit).toHaveBeenLastCalledWith(4, 7, 50, 50, defaultDesign);
  engine.dispose();
  engine.update(tracks, 120);
  expect(tone.disposeVoice).toHaveBeenCalledTimes(tracks.length + 1);
});

test('duplicate IDs fail before allocating voices or changing playback', async () => {
  const tracks = createTracks();
  tracks[0].steps[0] = true;
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(0, 0);
  const duplicate = { ...tracks[1], id: 'new-track' };
  expect(() => engine.update([duplicate, duplicate], 160)).toThrow(
    'Duplicate track ID',
  );
  expect(tone.createVoice).toHaveBeenCalledTimes(tracks.length);
  expect(tone.disposeVoice).not.toHaveBeenCalled();
  expect(tone.transport.bpm.value).toBe(120);
  tick(4, 0);
  expect(tone.hit.mock.contexts[1]).toBe(tone.hit.mock.contexts[0]);
  engine.dispose();
});

test('live mix edits ramp only the affected output and retain voices across reorder', async () => {
  const tracks = createTracks();
  tracks[0].pan = -1;
  tracks[0].volumeDb = -12;
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [first, second, third, fourth] = tone.outputs.mock.instances;
  expect(tone.outputs).toHaveBeenCalledWith({
    pan: -1,
    volume: -12,
    channelCount: 2,
  });
  expect(tone.connect).toHaveBeenCalledWith(first);
  tracks[0] = { ...tracks[0], pan: 1, volumeDb: -6 };
  engine.update([...tracks].reverse(), 120);
  expect(first.pan.linearRampTo).toHaveBeenCalledWith(1, 0.01, 0);
  expect(first.volume.linearRampTo).toHaveBeenCalledWith(-6, 0.01, 0);
  expect(second.pan.linearRampTo).not.toHaveBeenCalled();
  expect(second.volume.linearRampTo).not.toHaveBeenCalled();
  expect(tone.createVoice).toHaveBeenCalledTimes(tracks.length);
  expect(tone.outputs).toHaveBeenCalledTimes(tracks.length);
  engine.update(tracks.slice(1), 120);
  expect(first.dispose).toHaveBeenCalledOnce();
  expect(second.dispose).not.toHaveBeenCalled();
  engine.dispose();
  for (const output of [first, second, third, fourth])
    expect(output.dispose).toHaveBeenCalledOnce();
});

test('mute overrides multiple solos and unmuting restores the latest fader level', () => {
  const tracks = createTracks();
  tracks[0].solo = true;
  tracks[1].mute = true;
  const engine = new AudioEngine(tracks, 120);
  const [first, second, third, fourth] = tone.outputs.mock.instances;
  expect(tone.outputs).toHaveBeenCalledWith({
    pan: 0,
    volume: -Infinity,
    channelCount: 2,
  });
  tracks[1] = { ...tracks[1], solo: true };
  tracks[2] = { ...tracks[2], solo: true };
  engine.update(tracks, 120);
  expect(first.volume.linearRampTo).not.toHaveBeenCalled();
  expect(second.volume.linearRampTo).not.toHaveBeenCalled();
  expect(third.volume.linearRampTo).toHaveBeenCalledWith(0, 0.01, 0);
  expect(fourth.volume.linearRampTo).not.toHaveBeenCalled();
  tracks[0] = { ...tracks[0], mute: true };
  engine.update(tracks, 120);
  expect(first.volume.linearRampTo).toHaveBeenCalledWith(-Infinity, 0.01, 0);
  const cleared = tracks.map((track) => ({
    ...track,
    solo: false,
    volumeDb: -6,
  }));
  engine.update(cleared, 120);
  expect(first.volume.linearRampTo).toHaveBeenCalledOnce();
  expect(second.volume.linearRampTo).not.toHaveBeenCalled();
  expect(fourth.volume.linearRampTo).toHaveBeenCalledWith(-6, 0.01, 0);
  engine.update(
    cleared.map((track) => ({ ...track, mute: false })),
    120,
  );
  expect(first.volume.linearRampTo).toHaveBeenLastCalledWith(-6, 0.01, 0);
  expect(second.volume.linearRampTo).toHaveBeenCalledWith(-6, 0.01, 0);
  engine.dispose();
});

test('draws rests and notes at their exact audio times across a tempo change and wrap', async () => {
  const tracks = createTracks();
  tracks[0].steps[0] = true;
  const onStep = vi.fn();
  const engine = new AudioEngine(tracks, 120, onStep);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(3.75, 15);
  engine.update(tracks, 160);
  tick(4, 0);
  tick(4.1875, 1);
  expect(tone.hit.mock.calls).toEqual([[4, 0, 50, 50, defaultDesign]]);
  expect(onStep).not.toHaveBeenCalled();
  expect(tone.draw.mock.calls.map(([, time]) => time)).toEqual([
    3.75, 4, 4.1875,
  ]);
  for (const [draw] of tone.draw.mock.calls) draw();
  expect(onStep.mock.calls).toEqual([[15], [0], [1]]);
  engine.dispose();
});

test('Stop clears the playhead and old draws cannot restore it after restart or disposal', async () => {
  const onStep = vi.fn();
  const engine = new AudioEngine(createTracks(), 120, onStep);
  await engine.play();
  const [tick] = tone.schedule.mock.calls[0];
  tick(1, 4);
  engine.stop();
  expect(onStep.mock.calls).toEqual([[null]]);
  await engine.play();
  tick(2, 0);
  tick(2.25, 1);
  const [[oldDraw], [firstDraw], [queuedDraw]] = tone.draw.mock.calls;
  firstDraw();
  oldDraw();
  engine.dispose();
  queuedDraw();
  expect(onStep.mock.calls).toEqual([[null], [0], [null]]);
});

test('timestamps gestures against audible transport time and loops fractional pitch changes on note boundaries', async () => {
  const tracks = createTracks();
  tracks[0].steps.fill(true);
  tracks[0].automation = {
    shape: [{ tick: 12, value: 3 }],
    drive: [{ tick: 24, value: 35 }],
    sweep: [{ tick: 25, value: -7 }],
    tone: [{ tick: 12, value: 91 }],
    decay: [{ tick: 12, value: 32 }],
    pitch: [
      { tick: 0, value: 0 },
      { tick: 12, value: 7.13 },
    ],
  };
  const engine = new AudioEngine(tracks, 120);
  expect(engine.getLoopTick()).toBeNull();
  await engine.play();
  tone.transport.immediate.mockReturnValue(4.125);
  expect(engine.getLoopTick()).toBe(12);
  expect(tone.transport.getTicksAtTime).toHaveBeenLastCalledWith(4.125);
  const [tick] = tone.schedule.mock.calls[0];
  tick(0, 0);
  tick(0.25, 1);
  tick(0.5, 2);
  tick(4, 0);
  expect(tone.hit.mock.calls).toEqual([
    [0, 0, 50, 50, defaultDesign],
    [0.25, 7.13, 91, 32, { ...defaultDesign, shape: 3, drive: 35 }],
    [0.5, 7.13, 91, 32, { ...defaultDesign, shape: 3, drive: 35, sweep: -7 }],
    [4, 0, 50, 50, defaultDesign],
  ]);
  expect(tone.transport.scheduleRepeat).not.toHaveBeenCalled();
  engine.stop();
  expect(engine.getLoopTick()).toBeNull();
  engine.dispose();
});

test('automates volume and pan between hits, respects mute, and restores live settings on clear', async () => {
  const tracks = createTracks();
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [out] = tone.outputs.mock.instances;
  tracks[0] = {
    ...tracks[0],
    automation: {
      volumeDb: [{ tick: 12, value: -20 }],
      pan: [{ tick: 18, value: 1 }],
    },
  };
  engine.update(tracks, 120);
  const [[substep, interval]] = tone.transport.scheduleRepeat.mock.calls;
  expect(interval).toBe('4i');
  substep(0.125);
  expect(out.volume.linearRampTo).toHaveBeenLastCalledWith(-20, 0.01, 0.125);
  substep(0.1875);
  expect(out.pan.linearRampTo).toHaveBeenLastCalledWith(1, 0.01, 0.1875);
  substep(4);
  expect(out.pan.linearRampTo).toHaveBeenLastCalledWith(0, 0.01, 4);
  expect(out.volume.linearRampTo).toHaveBeenLastCalledWith(0, 0.01, 4);
  tracks[0] = { ...tracks[0], mute: true };
  engine.update(tracks, 120);
  substep(4.1875);
  expect(out.volume.linearRampTo.mock.calls.at(-1)?.[0]).toBe(-Infinity);
  tracks[0] = { ...tracks[0], mute: false, automation: {} };
  engine.update(tracks, 120);
  expect(tone.transport.clear).toHaveBeenCalledWith(12);
  expect(out.pan.linearRampTo.mock.calls.at(-1)?.[0]).toBe(0);
  expect(out.volume.linearRampTo.mock.calls.at(-1)?.[0]).toBe(0);
  engine.dispose();
});

test('Stop resets automation, and scheduled callbacks cannot leak into a later run', async () => {
  const tracks = createTracks();
  tracks[0].automation = { pan: [{ tick: 12, value: -1 }] };
  const engine = new AudioEngine(tracks, 120);
  await engine.play();
  const [out] = tone.outputs.mock.instances;
  const [old] = tone.transport.scheduleRepeat.mock.calls[0];
  old(0.125);
  engine.stop();
  expect(out.pan.linearRampTo.mock.calls.at(-1)?.[0]).toBe(0);
  expect(tone.transport.clear).toHaveBeenCalledWith(12);
  await engine.play();
  out.pan.linearRampTo.mockClear();
  old(0.125);
  expect(out.pan.linearRampTo).not.toHaveBeenCalled();
  engine.dispose();
  expect(tone.transport.clear).toHaveBeenCalledTimes(2);
});
