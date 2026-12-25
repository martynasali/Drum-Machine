import {
  MembraneSynth,
  MetalSynth,
  PluckSynth,
  PanVol,
  getDraw,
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
      return new MembraneSynth(synth);
    case 'metal':
      return new MetalSynth(synth);
    case 'pluck':
      return new PluckSynth();
  }
}

const fadeSeconds = 0.01;
type Channel = {
  track: Track;
  voice: ReturnType<typeof createVoice>;
  output: PanVol;
  volume: number;
};

export class AudioEngine {
  private channels = new Map<string, Channel>();
  private readonly transport = getTransport();
  private readonly sequence: Sequence<number>;
  private playback?: symbol;
  private pending?: symbol;
  private disposed = false;

  constructor(
    tracks: Track[],
    private tempo: number,
    private readonly onStep?: (step: number | null) => void,
  ) {
    this.syncTracks(tracks);
    // All tracks share one clock. Read the latest snapshot at each audio tick.
    this.sequence = new Sequence<number>(
      (time, step) => {
        const playback = this.playback;
        if (!playback) return;
        for (const { track, voice } of this.channels.values()) {
          if (!track.steps[step]) continue;
          const pitch = track.baseOctave + track.octave - 1;
          voice.triggerAttackRelease(`C${pitch}`, 0.3, time);
        }
        // Draw at the scheduled audio time, even on rests. Ignore frames from a previous run.
        if (onStep) {
          getDraw().schedule(() => {
            if (this.playback === playback) onStep(step);
          }, time);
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

    const hasSolo = tracks.some((track) => track.solo);
    const next = new Map<string, Channel>();
    for (const track of tracks) {
      const current = this.channels.get(track.id);
      const silent = track.mute || (hasSolo && !track.solo);
      const volume = silent ? -Infinity : track.volumeDb;
      // Explicit stereo preserves the original center level for mono voices.
      const output =
        current?.output ??
        new PanVol({ pan: track.pan, volume, channelCount: 2 }).toDestination();
      if (current && current.volume !== volume) {
        output.volume.linearRampTo(volume, fadeSeconds);
      }
      if (current && current.track.pan !== track.pan) {
        output.pan.linearRampTo(track.pan, fadeSeconds);
      }
      const voice =
        current?.track.instrument === track.instrument
          ? current.voice
          : createVoice(track.instrument).connect(output);
      next.set(track.id, { track, voice, output, volume });
    }
    for (const [id, { voice, output }] of this.channels) {
      if (next.get(id)?.voice !== voice) voice.dispose();
      if (!next.has(id)) output.dispose();
    }
    this.channels = next;
  }

  update(tracks: Track[], tempo: number) {
    if (this.disposed) return;
    this.syncTracks(tracks);
    if (this.playback && tempo !== this.tempo) this.transport.bpm.value = tempo;
    this.tempo = tempo;
  }

  async play() {
    if (this.playback || this.disposed || this.pending) return;
    // Stop can cancel an audio unlock, even if another Play follows it.
    const request = Symbol();
    this.pending = request;
    try {
      await start();
      if (this.pending !== request) return;
      this.transport.bpm.value = this.tempo;
      this.transport.start();
      this.playback = request;
    } catch (error) {
      if (this.pending === request) throw error;
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }

  stop() {
    this.pending = undefined;
    if (!this.playback) return;
    this.playback = undefined;
    this.transport.stop();
    this.onStep?.(null);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.sequence.dispose();
    this.syncTracks([]);
  }
}
