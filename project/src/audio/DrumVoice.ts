import { connect, getContext, type PanVol } from 'tone';
import {
  defaultDesign,
  type SoundDesign,
  type Instrument,
} from '../store/sequencerStore';

type Context = ReturnType<typeof getContext> | OfflineAudioContext;
const noiseBuffers = new WeakMap<Context, AudioBuffer>();

// Reuse a second of generated white noise. Every strike starts at a different phase.
function whiteNoise(context: Context) {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}

const shapes = ['sine', 'triangle', 'sawtooth', 'square'] as const;
const filters = ['lowpass', 'highpass', 'bandpass'] as const;

// Work backwards from the choke gate. All partials share the same effects,
// but editing a later hit must never change the tail of this one.
function effectInput(context: Context, gate: GainNode, design: SoundDesign) {
  let input: AudioNode = gate;
  if (design.drive > 0) {
    const shaper = context.createWaveShaper();
    const mix = design.drive / 100;
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) {
      const x = (2 * i) / (curve.length - 1) - 1;
      curve[i] = (1 - mix) * x + mix * 0.45 * Math.tanh(12 * x);
    }
    shaper.curve = curve;
    shaper.connect(input);
    input = shaper;
  }
  if (
    design.filterType !== 0 ||
    design.cutoff < 20000 ||
    design.resonance > 0
  ) {
    const filter = context.createBiquadFilter();
    filter.type = filters[design.filterType];
    filter.frequency.value = Math.min(design.cutoff, context.sampleRate * 0.45);
    // Web Audio low/high-pass Q is in dB. Band-pass uses a linear Q.
    const resonance = design.resonance / 100;
    filter.Q.value =
      filter.type === 'bandpass' ? 0.7 + 5 * resonance : 12 * resonance;
    filter.connect(input);
    input = filter;
  }
  return input;
}

type Hit = {
  time: number;
  gate: GainNode;
  sources: Set<AudioScheduledSourceNode>;
  choked: boolean;
};

export class DrumVoice {
  private readonly output: GainNode;
  private readonly hits = new Set<Hit>();

  constructor(
    private readonly instrument: Instrument,
    private readonly context: Context = getContext(),
  ) {
    this.output = context.createGain();
    // Reserve headroom for simultaneous hits, especially when panned together.
    this.output.gain.value = 0.5;
  }

  connect(output: PanVol | AudioNode) {
    connect(this.output, output);
    return this;
  }

  trigger(
    time: number,
    pitch: number,
    tone: number,
    decay: number,
    design: SoundDesign = defaultDesign,
  ) {
    const context = this.context;
    const hit: Hit = {
      time,
      gate: context.createGain(),
      sources: new Set(),
      choked: false,
    };
    hit.gate.connect(this.output);
    this.hits.add(hit);
    const tuning = 2 ** (pitch / 12);
    const brightness = tone / 100;
    const length = 2 ** ((decay - 50) / 30);
    const limit = context.sampleRate * 0.45;
    const input = effectInput(context, hit.gate, design);
    const attack = design.attack / 1000;
    // The original durations include a 1 ms attack. Keep decay independent
    // so even very short clicks can swell without reversing their envelopes.
    const extension = attack - 0.001;
    const sweepSeconds = design.sweepTime / 1000;

    // Multiply the native pitch bend and the user's sweep. Between their
    // endpoints both are exponential, so at most two ramps are needed.
    function tune(param: AudioParam, base: number, bend = 1, bendSeconds = 0) {
      const nativeEnd = bend === 1 ? 0 : bendSeconds;
      const sweepEnd = design.sweep === 0 ? 0 : sweepSeconds;
      const at = (t: number) => {
        const natural = t < nativeEnd ? bend ** (1 - t / nativeEnd) : 1;
        const extra =
          t < sweepEnd ? 2 ** ((design.sweep * (1 - t / sweepEnd)) / 12) : 1;
        return Math.min(limit, base * natural * extra);
      };
      param.setValueAtTime(at(0), time);
      const first = Math.min(nativeEnd, sweepEnd);
      const last = Math.max(nativeEnd, sweepEnd);
      if (first > 0 && first < last)
        param.exponentialRampToValueAtTime(at(first), time + first);
      if (last > 0) param.exponentialRampToValueAtTime(base, time + last);
    }

    // Each partial has its own attack and exponential decay. A separate gate
    // lets the closed hat damp the full open hat without resetting its envelopes.
    const envelope = (
      source: AudioScheduledSourceNode,
      start: number,
      level: number,
      duration: number,
    ) => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + attack);
      gain.gain.exponentialRampToValueAtTime(level * 0.001, start + duration);
      gain.connect(input);
      hit.sources.add(source);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        hit.sources.delete(source);
        if (!hit.sources.size) {
          hit.gate.disconnect();
          this.hits.delete(hit);
        }
      };
      return gain;
    };

    const partial = (
      hz: number,
      level: number,
      seconds: number,
      bend = 1,
      sweep = 0.03,
    ) => {
      const osc = context.createOscillator();
      const frequency = Math.min(limit, hz * tuning);
      osc.type = shapes[design.shape];
      tune(osc.frequency, frequency, bend, sweep);
      const duration = seconds * length + extension;
      osc.connect(envelope(osc, time, level, duration));
      osc.start(time);
      osc.stop(time + duration);
    };

    const noise = (hz: number, level: number, seconds: number, delay = 0) => {
      const source = context.createBufferSource();
      source.buffer = whiteNoise(context);
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      // Noise formants follow pitch more gently than the tuned partials.
      const center = hz * Math.sqrt(tuning) * 2 ** (2 * brightness - 1);
      tune(filter.frequency, limit * Math.tanh(center / limit));
      filter.Q.value = 0.9;
      const start = time + delay;
      source.connect(filter);
      filter.connect(envelope(source, start, level, seconds + extension));
      source.start(start, Math.random());
      source.stop(start + seconds + extension);
    };

    switch (this.instrument) {
      case 'kick':
        partial(52, 0.44, 0.59, 2.4 + 4 * brightness, 0.034);
        partial(104, 0.01 + 0.08 * brightness, 0.21, 2);
        noise(2400, 0.05 + 0.18 * brightness, 0.022);
        break;
      case 'snare':
        partial(187, 0.2, 0.24, 1.48, 0.016);
        partial(326, 0.1, 0.18, 1.18, 0.012);
        noise(3600, 0.27 + 0.12 * brightness, 0.31 * length);
        break;
      case 'clap':
        // Slightly staggered palms with a more diffuse final burst.
        for (const delay of [0, 0.011, 0.021]) noise(1420, 0.54, 0.032, delay);
        noise(1250, 0.4, 0.34 * length, 0.033);
        break;
      case 'closedHat':
      case 'openHat': {
        const duration = this.instrument === 'closedHat' ? 0.09 : 0.72;
        noise(8500, 0.18, duration * length);
        // Unevenly spaced modes give the hiss a metallic edge.
        for (const hz of [3151, 4177, 5711, 7331]) {
          partial(hz, 0.012 + brightness * 0.02, duration * 0.8);
        }
        break;
      }
      case 'tom':
        partial(115, 0.32, 0.68, 1.48, 0.08);
        partial(181, 0.04 + 0.1 * brightness, 0.36, 1.2, 0.045);
        noise(1100, 0.18, 0.048);
        break;
      case 'rimshot':
        partial(470, 0.17, 0.112);
        partial(1610, 0.08 + brightness * 0.13, 0.077);
        noise(2900, 0.2, 0.023);
        break;
      case 'percussion':
        // A struck bell with two detuned upper modes.
        partial(553, 0.12, 0.53);
        partial(845, 0.11, 0.39);
        partial(861, 0.07, 0.31);
        partial(2053, 0.012 + 0.09 * brightness, 0.17);
        break;
    }
  }

  choke(time: number) {
    for (const hit of this.hits) {
      if (hit.time > time || hit.choked) continue;
      hit.choked = true;
      hit.gate.gain.setValueAtTime(1, time);
      hit.gate.gain.linearRampToValueAtTime(0, time + 0.005);
    }
  }

  dispose() {
    this.output.disconnect();
    for (const hit of this.hits) {
      for (const source of hit.sources) source.stop();
    }
    this.hits.clear();
  }
}

// Draw the editor preview from the same graph as playback. Tone's shared
// transport and context stay live while the independent render runs.
export async function renderVoice(
  instrument: Instrument,
  pitch: number,
  tone: number,
  decay: number,
  design: SoundDesign = defaultDesign,
): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 44100, 44100);
  const voice = new DrumVoice(instrument, context).connect(context.destination);
  voice.trigger(0, pitch, tone, decay, design);
  try {
    const buffer = await context.startRendering();
    return buffer.getChannelData(0);
  } finally {
    voice.dispose();
  }
}
