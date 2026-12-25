import { beforeEach, expect, test, vi } from 'vitest';
import { DrumVoice } from './DrumVoice';

function parameter() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn((target: number) => {
      // Web Audio rejects zero exponential targets, even on quiet harmonics.
      expect(target).toBeGreaterThan(0);
    }),
  };
}

function source() {
  return {
    type: '',
    frequency: parameter(),
    start: vi.fn(),
    stop: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

const context = {
  sampleRate: 48000,
  createGain: vi.fn(() => ({
    gain: parameter(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  })),
  createOscillator: vi.fn(source),
  createBufferSource: vi.fn(source),
  createBiquadFilter: vi.fn(() => ({
    type: '',
    frequency: parameter(),
    Q: parameter(),
    connect: vi.fn(),
  })),
  createBuffer: () => ({ getChannelData: () => new Float32Array(10) }),
};

vi.mock('tone', () => ({ getContext: () => context, connect: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
});

test('kick settles at its tuned fundamental on the audio clock', () => {
  const voice = new DrumVoice('kick');
  voice.trigger(2, 0, 0, 50);
  voice.trigger(3, 12.25, 100, 50);
  const hits = context.createOscillator.mock.results.map(
    (result) => result.value,
  );
  const body = (time: number) =>
    hits.find((hit) => hit.start.mock.calls[0][0] === time);
  const fundamental = (time: number) =>
    body(time).frequency.exponentialRampToValueAtTime.mock.calls[0][0];
  expect(fundamental(2)).toBeCloseTo(52);
  expect(fundamental(3)).toBeCloseTo(52 * 2 ** (12.25 / 12));
  voice.dispose();
});

test('a choke fades a ringing hat without cutting off a later scheduled hit', () => {
  const hat = new DrumVoice('openHat');
  hat.trigger(1, 0, 50, 50);
  hat.trigger(2, 0, 50, 50);
  hat.choke(1.1);
  const fades = context.createGain.mock.results.flatMap(({ value }) =>
    value.gain.linearRampToValueAtTime.mock.calls.filter(
      ([level]: number[]) => level === 0,
    ),
  );
  expect(fades).toHaveLength(1);
  expect(fades[0][1]).toBeGreaterThan(1.1);
  expect(fades[0][1]).toBeLessThan(1.11);
  hat.dispose();
  for (const { value } of [
    ...context.createOscillator.mock.results,
    ...context.createBufferSource.mock.results,
  ]) {
    expect(value.stop).toHaveBeenLastCalledWith();
  }
});
