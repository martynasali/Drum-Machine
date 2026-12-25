import { beforeEach, expect, test, vi } from 'vitest';
import { AudioEngine, createPattern } from './AudioEngine';

const tone = vi.hoisted(() => ({
  resume: vi.fn<() => Promise<void>>(),
  transport: { start: vi.fn(), stop: vi.fn(), bpm: { value: 0 } },
  hit: vi.fn(),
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

vi.mock('tone', () => {
  class Voice {
    toDestination() {
      return this;
    }
    triggerAttackRelease = tone.hit;
    dispose = tone.disposeVoice;
  }
  return {
    MembraneSynth: Voice,
    MetalSynth: Voice,
    PluckSynth: Voice,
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
});

test('one eighth-note clock reads live edits and forwards the exact audio time', async () => {
  const pattern = createPattern();
  pattern[0].steps[0] = true;
  const engine = new AudioEngine(pattern, 120);
  await engine.play();
  await engine.play();
  const [tick, steps, duration] = tone.schedule.mock.calls[0];
  expect(steps).toEqual(Array.from({ length: 16 }, (_, i) => i));
  expect(duration).toBe('8n');
  expect(tone.transport.bpm.value).toBe(120);
  tick(0, 0);
  const updated = createPattern();
  updated[3].steps[1] = true;
  updated[3].octave = 2;
  engine.update(updated, 160);
  tick(0.25, 1);
  tick(0.4375, 2);
  tick(3.0625, 0);
  expect(tone.hit.mock.calls).toEqual([
    ['C1', 0.3, 0],
    ['C3', 0.3, 0.25],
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
  expect(tone.disposeVoice).toHaveBeenCalledTimes(4);
});

test('Stop or disposal cancels a pending Play without a late restart', async () => {
  const engine = new AudioEngine(createPattern(), 100);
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
  const engine = new AudioEngine(createPattern(), 100);
  tone.resume.mockRejectedValueOnce(new Error('blocked'));
  await expect(engine.play()).rejects.toThrow('blocked');
  await engine.play();
  expect(tone.transport.start).toHaveBeenCalledTimes(1);
  engine.dispose();
});

test('a cancelled audio unlock cannot report a stale error after retry', async () => {
  const engine = new AudioEngine(createPattern(), 100);
  tone.resume.mockRejectedValueOnce(new Error('interrupted'));
  const cancelled = engine.play();
  engine.stop();
  await engine.play();
  await expect(cancelled).resolves.toBeUndefined();
  engine.dispose();
});
