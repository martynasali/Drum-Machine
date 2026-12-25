import { connect, getContext, type PanVol } from 'tone';
import type { Instrument } from '../store/sequencerStore';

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

  trigger(time: number, pitch: number, tone: number, decay: number) {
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
      gain.gain.linearRampToValueAtTime(level, start + 0.001);
      gain.gain.exponentialRampToValueAtTime(level * 0.001, start + duration);
      gain.connect(hit.gate);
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
      osc.frequency.setValueAtTime(Math.min(limit, frequency * bend), time);
      if (bend !== 1)
        osc.frequency.exponentialRampToValueAtTime(frequency, time + sweep);
      const duration = seconds * length;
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
      filter.frequency.value = limit * Math.tanh(center / limit);
      filter.Q.value = 0.9;
      const start = time + delay;
      source.connect(filter);
      filter.connect(envelope(source, start, level, seconds));
      source.start(start, Math.random());
      source.stop(start + seconds);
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
): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 44100, 44100);
  const voice = new DrumVoice(instrument, context).connect(context.destination);
  voice.trigger(0, pitch, tone, decay);
  try {
    const buffer = await context.startRendering();
    return buffer.getChannelData(0);
  } finally {
    voice.dispose();
  }
}
