import { createStore } from 'zustand/vanilla';

export const stepCount = 16;
export const maxOctave = 5;
export const minVolumeDb = -60;
export const maxVolumeDb = 0;
const defaultTempo = 100;

export type Track = {
  id: string;
  instrument: 'membrane' | 'metal' | 'pluck';
  baseOctave: number;
  octave: number;
  steps: boolean[];
  volumeDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
};

function createTrack(
  id: string,
  instrument: Track['instrument'],
  baseOctave: number,
): Track {
  return {
    id,
    instrument,
    baseOctave,
    octave: 1,
    steps: Array<boolean>(stepCount).fill(false),
    volumeDb: 0,
    pan: 0,
    mute: false,
    solo: false,
  };
}

export function createTracks(): Track[] {
  return [
    createTrack('membrane-1', 'membrane', 1),
    createTrack('membrane-2', 'membrane', 2),
    createTrack('metal', 'metal', 3),
    createTrack('pluck', 'pluck', 2),
  ];
}

type SequencerState = {
  tracks: Track[];
  tempo: number;
  toggleStep(id: string, step: number): void;
  setOctave(id: string, value: number): void;
  setVolumeDb(id: string, value: number): void;
  setPan(id: string, value: number): void;
  toggleMute(id: string): void;
  toggleSolo(id: string): void;
  setTempo(value: number): void;
};

export function createSequencerStore() {
  return createStore<SequencerState>((set) => {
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
      toggleStep(id, step) {
        if (!Number.isInteger(step) || step < 0 || step >= stepCount) return;
        editTrack(id, (track) => {
          const steps = [...track.steps];
          steps[step] = !steps[step];
          return { ...track, steps };
        });
      },
      setOctave(id, octave) {
        if (!Number.isInteger(octave) || octave < 0 || octave > maxOctave)
          return;
        editTrack(id, (track) => ({ ...track, octave }));
      },
      setVolumeDb(id, volumeDb) {
        if (volumeDb >= minVolumeDb && volumeDb <= maxVolumeDb) {
          editTrack(id, (track) => ({ ...track, volumeDb }));
        }
      },
      setPan(id, pan) {
        if (pan >= -1 && pan <= 1) {
          editTrack(id, (track) => ({ ...track, pan }));
        }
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
