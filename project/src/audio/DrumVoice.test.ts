import { beforeEach, expect, test, vi } from 'vitest';
import { defaultDesign } from '../store/sequencerStore';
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
  createWaveShaper: vi.fn(() => ({
    curve: new Float32Array(0),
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

test('shape, attack and pitch sweep combine with the native kick envelope for one hit', () => {
  const voice = new DrumVoice('kick');
  voice.trigger(1, 0, 50, 50, {
    ...defaultDesign,
    shape: 3,
    attack: 200,
    sweep: 12,
    sweepTime: 100,
  });
  voice.trigger(2, 0, 50, 50);
  const [altered, , original] = context.createOscillator.mock.results.map(
    ({ value }) => value,
  );
  expect(altered.type).toBe('square');
  expect(original.type).toBe('sine');
  expect(altered.frequency.setValueAtTime.mock.calls[0][0]).toBeCloseTo(
    52 * 4.4 * 2,
  );
  expect(
    altered.frequency.exponentialRampToValueAtTime.mock.calls[0][0],
  ).toBeCloseTo(52 * 2 ** 0.66);
  expect(
    altered.frequency.exponentialRampToValueAtTime,
  ).toHaveBeenLastCalledWith(52, 1.1);
  const envelope = altered.connect.mock.calls[0][0].gain;
  expect(envelope.linearRampToValueAtTime).toHaveBeenCalledWith(0.44, 1.2);
  expect(altered.stop.mock.calls[0][0]).toBeCloseTo(1 + 0.59 + 0.199);
  expect(original.stop.mock.calls[0][0]).toBeCloseTo(2.59);
  voice.dispose();
});

test('noise-only clap sweeps its formants and supports filter and distortion', () => {
  const voice = new DrumVoice('clap');
  voice.trigger(2, 0, 50, 50, {
    ...defaultDesign,
    filterType: 1,
    cutoff: 500,
    resonance: 50,
    drive: 80,
    sweep: -12,
    sweepTime: 100,
  });
  expect(context.createOscillator).not.toHaveBeenCalled();
  const filters = context.createBiquadFilter.mock.results.map(
    ({ value }) => value,
  );
  const filter = filters.find((f) => f.type === 'highpass');
  expect(filter.frequency.value).toBe(500);
  expect(filter.Q.value).toBeGreaterThan(0);
  const formants = filters.filter((f) => f.type === 'bandpass');
  expect(formants).toHaveLength(4);
  for (const band of formants) {
    const [target, end] =
      band.frequency.exponentialRampToValueAtTime.mock.calls[0];
    expect(band.frequency.setValueAtTime.mock.calls[0][0]).toBeLessThan(target);
    expect(end).toBeCloseTo(2.1);
  }
  const curve = context.createWaveShaper.mock.results[0].value.curve;
  expect(curve[(curve.length - 1) / 2]).toBe(0);
  expect(Math.max(...curve)).toBeLessThanOrEqual(1);
  voice.dispose();
});

test('neutral design keeps the dry bell free of filters and distortion', () => {
  const voice = new DrumVoice('percussion');
  voice.trigger(0, 0, 50, 50);
  expect(context.createBiquadFilter).not.toHaveBeenCalled();
  expect(context.createWaveShaper).not.toHaveBeenCalled();
  for (const { value } of context.createOscillator.mock.results) {
    expect(value.type).toBe('sine');
    expect(value.frequency.exponentialRampToValueAtTime).not.toHaveBeenCalled();
  }
  voice.dispose();
});
