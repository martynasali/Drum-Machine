import { createStore } from 'zustand/vanilla';

export const stepCount = 16;
export const ticksPerStep = 24;
export const loopTicks = stepCount * ticksPerStep;
export const maxPitch = 48;
export const minPitch = -maxPitch;
export const minVolumeDb = -60;
export const maxVolumeDb = 0;
const defaultTempo = 100;

export const instrumentNames = {
  kick: 'Kick',
  snare: 'Snare',
  clap: 'Clap',
  closedHat: 'Closed hat',
  openHat: 'Open hat',
  tom: 'Tom',
  rimshot: 'Rimshot',
  percussion: 'Percussion',
} as const;

export type Instrument = keyof typeof instrumentNames;
export const designRanges = {
  shape: { min: 0, max: 3, step: 1, defaultValue: 0 },
  attack: { min: 1, max: 200, step: 1, defaultValue: 1 },
  filterType: { min: 0, max: 2, step: 1, defaultValue: 0 },
  cutoff: { min: 20, max: 20000, step: 1, defaultValue: 20000 },
  resonance: { min: 0, max: 100, step: 0.1, defaultValue: 0 },
  drive: { min: 0, max: 100, step: 0.1, defaultValue: 0 },
  sweep: { min: -48, max: 48, step: 0.1, defaultValue: 0 },
  sweepTime: { min: 1, max: 500, step: 1, defaultValue: 80 },
} as const;

export type SoundDesign = Record<keyof typeof designRanges, number>;
const designKeys = Object.keys(designRanges) as (keyof SoundDesign)[];
export const defaultDesign = Object.fromEntries(
  designKeys.map((key) => [key, designRanges[key].defaultValue]),
) as SoundDesign;

export type Parameter =
  'volumeDb' | 'pan' | 'pitch' | 'tone' | 'decay' | keyof SoundDesign;
export type Point = { tick: number; value: number };
export type Automation = Partial<Record<Parameter, Point[]>>;

export type Track = SoundDesign & {
  automation: Automation;
  suspended: Automation;
  id: string;
  instrument: Instrument;
  pitch: number; // Semitones relative to the voice's original tuning.
  tone: number;
  decay: number;
  steps: boolean[];
  volumeDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
};

// Changes hold until the next point. Binary search avoids scanning a full
// recorded drag on every scheduled tick.
export function valueAt(track: Track, param: Parameter, tick: number) {
  const lane = track.automation[param];
  if (!lane) return track[param];
  const position = tick % loopTicks;
  let low = 0;
  let high = lane.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (lane[mid].tick <= position) low = mid + 1;
    else high = mid;
  }
  return lane[low - 1]?.value ?? track[param];
}

export function designAt(track: Track, tick: number | null): SoundDesign {
  const design = { ...defaultDesign };
  for (const key of designKeys) {
    design[key] = tick === null ? track[key] : valueAt(track, key, tick);
  }
  return design;
}

function validValue(param: Parameter, value: number) {
  switch (param) {
    case 'pitch':
      return (
        value >= minPitch &&
        value <= maxPitch &&
        Math.round(value * 100) / 100 === value
      );
    case 'tone':
    case 'decay':
      return value >= 0 && value <= 100;
    case 'volumeDb':
      return value >= minVolumeDb && value <= maxVolumeDb;
    case 'pan':
      return value >= -1 && value <= 1;
    default: {
      const { min, max, step } = designRanges[param];
      // Multiply by ten rather than divide by 0.1 to preserve exact tenths.
      return (
        value >= min && value <= max && Number.isInteger(value * (1 / step))
      );
    }
  }
}

function resumeTracks(tracks: Track[]) {
  if (!tracks.some((track) => Object.keys(track.suspended).length))
    return tracks;
  return tracks.map((track) => {
    if (!Object.keys(track.suspended).length) return track;
    return {
      ...track,
      automation: { ...track.automation, ...track.suspended },
      suspended: {},
    };
  });
}

function createTrack(instrument: Instrument): Track {
  return {
    ...defaultDesign,
    id: instrument,
    automation: {},
    suspended: {},
    instrument,
    pitch: 0,
    tone: 50,
    decay: 50,
    steps: Array<boolean>(stepCount).fill(false),
    volumeDb: 0,
    pan: 0,
    mute: false,
    solo: false,
  };
}

export function createTracks(): Track[] {
  return (Object.keys(instrumentNames) as Instrument[]).map(createTrack);
}

type SequencerState = {
  tracks: Track[];
  tempo: number;
  recording: boolean;
  toggleRecording(): void;
  disarm(): void;
  resumeAutomation(): void;
  editParameter(
    id: string,
    param: Parameter,
    value: number,
    tick: number | null,
  ): void;
  clearAutomation(id: string, param: Parameter): void;
  toggleStep(id: string, step: number): void;
  setPitch(id: string, value: number): void;
  setVolumeDb(id: string, value: number): void;
  setPan(id: string, value: number): void;
  toggleMute(id: string): void;
  toggleSolo(id: string): void;
  setTempo(value: number): void;
};

export function createSequencerStore() {
  return createStore<SequencerState>((set, get) => {
    // A take starts fresh for each lane on first touch. Track lane identity
    // outside the song data so reordering or clearing a track stays safe.
    let written = new WeakSet<Point[]>();
    function editTrack(id: string, edit: (track: Track) => Track) {
      set((state) => {
        const index = state.tracks.findIndex((track) => track.id === id);
        if (index === -1) return state;
        const tracks = [...state.tracks];
        tracks[index] = edit(tracks[index]);
        return { tracks };
      });
    }

    return {
      tracks: createTracks(),
      tempo: defaultTempo,
      recording: false,
      toggleRecording() {
        if (get().recording) return get().disarm();
        written = new WeakSet();
        set((state) => ({
          recording: true,
          tracks: resumeTracks(state.tracks),
        }));
      },
      disarm() {
        if (get().recording) set({ recording: false });
      },
      resumeAutomation() {
        const current = get().tracks;
        const tracks = resumeTracks(current);
        if (tracks !== current) set({ tracks });
      },
      clearAutomation(id, param) {
        editTrack(id, (track) => {
          const automation = { ...track.automation };
          const suspended = { ...track.suspended };
          delete automation[param];
          delete suspended[param];
          return { ...track, automation, suspended };
        });
      },
      editParameter(id, param, value, tick) {
        if (!validValue(param, value)) return;
        if (tick !== null && (!Number.isInteger(tick) || tick < 0)) return;
        editTrack(id, (track) => {
          const previous = track.automation[param];
          if (!get().recording || tick === null) {
            if (!previous) return { ...track, [param]: value };
            const automation = { ...track.automation };
            delete automation[param];
            return {
              ...track,
              [param]: value,
              automation,
              suspended: { ...track.suspended, [param]: previous },
            };
          }

          const position = tick % loopTicks;
          const lane =
            previous && written.has(previous)
              ? [...previous]
              : [{ tick: 0, value: track[param] }];
          const point = { tick: position, value };
          const index = lane.findIndex((p) => p.tick >= position);
          if (index === -1) lane.push(point);
          else if (lane[index].tick === position) lane[index] = point;
          else lane.splice(index, 0, point);
          written.add(lane);
          const suspended = { ...track.suspended };
          delete suspended[param];
          return {
            ...track,
            automation: { ...track.automation, [param]: lane },
            suspended,
          };
        });
      },
      toggleStep(id, step) {
        if (!Number.isInteger(step) || step < 0 || step >= stepCount) return;
        editTrack(id, (track) => {
          const steps = [...track.steps];
          steps[step] = !steps[step];
          return { ...track, steps };
        });
      },
      setPitch(id, pitch) {
        get().editParameter(id, 'pitch', pitch, null);
      },
      setVolumeDb(id, volumeDb) {
        get().editParameter(id, 'volumeDb', volumeDb, null);
      },
      setPan(id, pan) {
        get().editParameter(id, 'pan', pan, null);
      },
      toggleMute(id) {
        editTrack(id, (track) => ({ ...track, mute: !track.mute }));
      },
      toggleSolo(id) {
        editTrack(id, (track) => ({ ...track, solo: !track.solo }));
      },
      setTempo(value) {
        set({ tempo: value >= 1 && value <= 1000 ? value : defaultTempo });
      },
    };
  });
}

export type SequencerStore = ReturnType<typeof createSequencerStore>;
