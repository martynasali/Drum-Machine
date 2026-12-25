import {
  WaveShaper,
  PanVol,
  getDraw,
  getTransport,
  Sequence,
  start,
} from 'tone';
import { DrumVoice } from './DrumVoice';
import {
  designAt,
  loopTicks,
  stepCount,
  ticksPerStep,
  valueAt,
  type Track,
} from '../store/sequencerStore';

const stepIndices = Array.from({ length: stepCount }, (_, index) => index);
const fadeSeconds = 0.01;

// Leave normal fader levels untouched. Shape coincident drum attacks sample by
// sample so even the first transient stays below full scale.
function softClip(sample: number) {
  const magnitude = Math.abs(sample);
  const knee = 0.7;
  if (magnitude <= knee) return sample;
  const headroom = 0.98 - knee;
  return (
    Math.sign(sample) *
    (knee + headroom * Math.tanh((magnitude - knee) / headroom))
  );
}

type Channel = {
  track: Track;
  voice: DrumVoice;
  output: PanVol;
  volume: number;
  pan: number;
  silent: boolean;
};

export class AudioEngine {
  private channels = new Map<string, Channel>();
  private readonly transport = getTransport();
  private readonly master = new WaveShaper(softClip, 4097).toDestination();
  private previewGeneration = 0;
  private readonly sequence: Sequence<number>;
  private playback?: symbol;
  private automationEvent?: number;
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
        // A closed hat wins simultaneous hits, regardless of track order.
        const closed = [...this.channels.values()].some(
          ({ track, silent }) =>
            !silent && track.instrument === 'closedHat' && track.steps[step],
        );
        for (const channel of this.channels.values()) {
          const { track, silent } = channel;
          if (
            !track.steps[step] ||
            silent ||
            (closed && track.instrument === 'openHat')
          )
            continue;
          this.trigger(channel, time, step * ticksPerStep);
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

  private trigger(
    { track, voice }: Channel,
    time: number,
    tick: number | null,
  ) {
    if (track.instrument === 'closedHat') {
      for (const channel of this.channels.values()) {
        if (channel.track.instrument === 'openHat') channel.voice.choke(time);
      }
    }
    const setting = (key: 'pitch' | 'tone' | 'decay') =>
      tick === null ? track[key] : valueAt(track, key, tick);
    voice.trigger(
      time,
      setting('pitch'),
      setting('tone'),
      setting('decay'),
      designAt(track, tick),
    );
  }

  async preview(id: string) {
    if (this.disposed) return;
    const generation = this.previewGeneration;
    try {
      await start();
    } catch (error) {
      if (generation === this.previewGeneration) throw error;
      return;
    }
    // A user may stop, unmount or edit tracks while audio is unlocking.
    if (generation !== this.previewGeneration) return;
    const channel = this.channels.get(id);
    if (!channel || channel.silent) return;
    this.trigger(channel, this.transport.immediate(), this.getLoopTick());
  }

  // Transport callbacks run ahead of audible time. Gestures and knob readouts
  // need the audio context's current position instead of the scheduling horizon.
  getLoopTick(): number | null {
    if (!this.playback) return null;
    const ticks = this.transport.getTicksAtTime(this.transport.immediate());
    return Math.floor(ticks / this.ticksPerPoint) % loopTicks;
  }

  private get ticksPerPoint() {
    return this.transport.PPQ / (2 * ticksPerStep);
  }

  private syncAutomation() {
    const playback = this.playback;
    const needed =
      playback &&
      [...this.channels.values()].some(
        ({ track }) =>
          track.automation.volumeDb?.length || track.automation.pan?.length,
      );
    if (!needed) {
      if (this.automationEvent !== undefined) {
        this.transport.clear(this.automationEvent);
        this.automationEvent = undefined;
      }
      return;
    }
    if (this.automationEvent !== undefined) return;
    this.automationEvent = this.transport.scheduleRepeat(
      (time) => {
        if (playback !== this.playback) return;
        const tick =
          Math.round(this.transport.getTicksAtTime(time) / this.ticksPerPoint) %
          loopTicks;
        for (const channel of this.channels.values()) {
          const { track, output, silent } = channel;
          if (track.automation.volumeDb && !silent) {
            const volume = valueAt(track, 'volumeDb', tick);
            if (volume !== channel.volume) {
              output.volume.linearRampTo(volume, fadeSeconds, time);
              channel.volume = volume;
            }
          }
          if (track.automation.pan) {
            const pan = valueAt(track, 'pan', tick);
            if (pan !== channel.pan) {
              output.pan.linearRampTo(pan, fadeSeconds, time);
              channel.pan = pan;
            }
          }
        }
      },
      `${this.ticksPerPoint}i`,
      0,
    );
  }

  private syncTracks(tracks: Track[]) {
    const ids = new Set<string>();
    for (const { id } of tracks) {
      if (ids.has(id)) throw new Error(`Duplicate track ID: ${id}`);
      ids.add(id);
    }

    const hasSolo = tracks.some((track) => track.solo);
    const tick = this.getLoopTick();
    const next = new Map<string, Channel>();
    for (const track of tracks) {
      const current = this.channels.get(track.id);
      const silent = track.mute || (hasSolo && !track.solo);
      // Preserve scheduled values on unrelated edits. A lane change or clear
      // must replace any ramps queued by the transport's lookahead.
      const lanes = track.automation;
      const volumeChanged =
        current?.track.automation.volumeDb !== lanes.volumeDb;
      const panChanged = current?.track.automation.pan !== lanes.pan;
      let volume = silent ? -Infinity : track.volumeDb;
      let pan = track.pan;
      if (tick !== null && lanes.volumeDb && !silent) {
        volume =
          current && !volumeChanged && !current.silent
            ? current.volume
            : valueAt(track, 'volumeDb', tick);
      }
      if (tick !== null && lanes.pan) {
        pan =
          current && !panChanged ? current.pan : valueAt(track, 'pan', tick);
      }

      // Explicit stereo preserves the original center level for mono voices.
      const output =
        current?.output ??
        new PanVol({ pan, volume, channelCount: 2 }).connect(this.master);
      if (current && (current.volume !== volume || volumeChanged)) {
        output.volume.linearRampTo(
          volume,
          fadeSeconds,
          this.transport.immediate(),
        );
      }
      if (current && (current.pan !== pan || panChanged)) {
        output.pan.linearRampTo(pan, fadeSeconds, this.transport.immediate());
      }
      const voice =
        current?.track.instrument === track.instrument
          ? current.voice
          : new DrumVoice(track.instrument).connect(output);
      next.set(track.id, { track, voice, output, volume, pan, silent });
    }
    for (const [id, { voice, output }] of this.channels) {
      if (next.get(id)?.voice !== voice) voice.dispose();
      if (!next.has(id)) output.dispose();
    }
    this.channels = next;
    this.syncAutomation();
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
      this.playback = request;
      this.syncAutomation();
      this.transport.start();
    } catch (error) {
      if (this.pending === request) {
        this.playback = undefined;
        this.syncAutomation();
        throw error;
      }
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }

  stop() {
    this.previewGeneration++;
    this.pending = undefined;
    if (!this.playback) return;
    this.playback = undefined;
    this.transport.stop();
    this.syncAutomation();
    for (const channel of this.channels.values()) {
      const { track, output, silent } = channel;
      if (track.automation.pan) {
        channel.pan = track.pan;
        output.pan.linearRampTo(
          track.pan,
          fadeSeconds,
          this.transport.immediate(),
        );
      }
      if (track.automation.volumeDb) {
        channel.volume = silent ? -Infinity : track.volumeDb;
        output.volume.linearRampTo(
          channel.volume,
          fadeSeconds,
          this.transport.immediate(),
        );
      }
    }
    this.onStep?.(null);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.sequence.dispose();
    this.syncTracks([]);
    this.master.dispose();
  }
}
