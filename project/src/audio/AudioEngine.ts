import {
  MembraneSynth,
  MetalSynth,
  PluckSynth,
  getTransport,
  Sequence,
  start,
} from 'tone';

const synth = {
  pitchDecay: 0.05,
  octaves: 4,
  oscillator: {
    type: 'fmsine' as const,
    phase: 140,
    modulationType: 'sine' as const,
    modulationIndex: 0.8,
    partials: [1],
  },
  envelope: {
    attack: 0.01,
    decay: 0.74,
    sustain: 0.71,
    release: 0.05,
    attackCurve: 'exponential' as const,
  },
};

const baseOctaves = [1, 2, 3, 2];
const stepIndices = Array.from({ length: 16 }, (_, index) => index);
export const maxOctave = 5;

export function createPattern() {
  return baseOctaves.map(() => ({
    steps: stepIndices.map(() => false),
    octave: 1,
  }));
}

type Pattern = ReturnType<typeof createPattern>;

export class AudioEngine {
  private readonly voices = [
    new MembraneSynth(synth).toDestination(),
    new MembraneSynth(synth).toDestination(),
    new MetalSynth(synth).toDestination(),
    new PluckSynth().toDestination(),
  ];
  private readonly transport = getTransport();
  private readonly sequence: Sequence<number>;
  private playing = false;
  private pending?: symbol;
  private disposed = false;

  constructor(
    private pattern: Pattern,
    private tempo: number,
  ) {
    // All tracks share one clock. Read the latest snapshot at each audio tick.
    this.sequence = new Sequence<number>(
      (time, step) => {
        if (!this.playing) return;
        this.pattern.forEach(({ steps, octave }, track) => {
          if (!steps[step]) return;
          const pitch = baseOctaves[track] + octave - 1;
          this.voices[track].triggerAttackRelease(`C${pitch}`, 0.3, time);
        });
      },
      stepIndices,
      '8n',
    ).start(0);
  }

  update(pattern: Pattern, tempo: number) {
    this.pattern = pattern;
    if (this.playing && tempo !== this.tempo) this.transport.bpm.value = tempo;
    this.tempo = tempo;
  }

  async play() {
    if (this.playing || this.disposed || this.pending) return;
    // Stop can cancel an audio unlock, even if another Play follows it.
    const request = Symbol();
    this.pending = request;
    try {
      await start();
      if (this.pending !== request) return;
      this.transport.bpm.value = this.tempo;
      this.transport.start();
      this.playing = true;
    } catch (error) {
      if (this.pending === request) throw error;
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }

  stop() {
    this.pending = undefined;
    if (!this.playing) return;
    this.playing = false;
    this.transport.stop();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.sequence.dispose();
    for (const voice of this.voices) voice.dispose();
  }
}
