import {
  MembraneSynth,
  MetalSynth,
  PluckSynth,
  getTransport,
  Sequence,
  start,
} from 'tone';
import { stepCount, type Track } from '../store/sequencerStore';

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

const stepIndices = Array.from({ length: stepCount }, (_, index) => index);

function createVoice(instrument: Track['instrument']) {
  switch (instrument) {
    case 'membrane':
      return new MembraneSynth(synth).toDestination();
    case 'metal':
      return new MetalSynth(synth).toDestination();
    case 'pluck':
      return new PluckSynth().toDestination();
  }
}

type Channel = { track: Track; voice: ReturnType<typeof createVoice> };

export class AudioEngine {
  private channels = new Map<string, Channel>();
  private readonly transport = getTransport();
  private readonly sequence: Sequence<number>;
  private playing = false;
  private pending?: symbol;
  private disposed = false;

  constructor(
    tracks: Track[],
    private tempo: number,
  ) {
    this.syncTracks(tracks);
    // All tracks share one clock. Read the latest snapshot at each audio tick.
    this.sequence = new Sequence<number>(
      (time, step) => {
        if (!this.playing) return;
        for (const { track, voice } of this.channels.values()) {
          if (!track.steps[step]) continue;
          const pitch = track.baseOctave + track.octave - 1;
          voice.triggerAttackRelease(`C${pitch}`, 0.3, time);
        }
      },
      stepIndices,
      '8n',
    ).start(0);
  }

  private syncTracks(tracks: Track[]) {
    const ids = new Set<string>();
    for (const { id } of tracks) {
      if (ids.has(id)) throw new Error(`Duplicate track ID: ${id}`);
      ids.add(id);
    }

    const next = new Map<string, Channel>();
    for (const track of tracks) {
      const current = this.channels.get(track.id);
      const voice =
        current?.track.instrument === track.instrument
          ? current.voice
          : createVoice(track.instrument);
      next.set(track.id, { track, voice });
    }
    for (const [id, { voice }] of this.channels) {
      if (next.get(id)?.voice !== voice) voice.dispose();
    }
    this.channels = next;
  }

  update(tracks: Track[], tempo: number) {
    if (this.disposed) return;
    this.syncTracks(tracks);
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
    for (const { voice } of this.channels.values()) voice.dispose();
    this.channels.clear();
  }
}
