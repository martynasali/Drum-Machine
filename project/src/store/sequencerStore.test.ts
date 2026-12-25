import { expect, test } from 'vitest';
import {
  createSequencerStore,
  designAt,
  defaultDesign,
  instrumentNames,
  loopTicks,
  ticksPerStep,
  valueAt,
} from './sequencerStore';

test('creates the eight-voice kit and serializes the edited song as data', () => {
  const store = createSequencerStore();
  const { tracks, toggleStep, setTempo, setPitch } = store.getState();
  expect(
    tracks.map(({ id, instrument }) => [id, instrumentNames[instrument]]),
  ).toEqual([
    ['kick', 'Kick'],
    ['snare', 'Snare'],
    ['clap', 'Clap'],
    ['closedHat', 'Closed hat'],
    ['openHat', 'Open hat'],
    ['tom', 'Tom'],
    ['rimshot', 'Rimshot'],
    ['percussion', 'Percussion'],
  ]);
  for (const track of tracks) {
    expect(track).toMatchObject({
      pitch: 0,
      tone: 50,
      decay: 50,
      steps: Array(16).fill(false),
      volumeDb: 0,
      pan: 0,
      mute: false,
      solo: false,
    });
  }
  toggleStep(tracks[2].id, 15);
  setPitch(tracks[2].id, -3.25);
  setTempo(140);
  const state = store.getState();
  expect(state.tempo).toBe(140);
  expect(state.tracks[2].pitch).toBe(-3.25);
  const data = { tracks: state.tracks, tempo: state.tempo };
  expect(JSON.parse(JSON.stringify(data))).toStrictEqual(data);
});

test('edits follow IDs through reorder and leave other tracks and players alone', () => {
  const store = createSequencerStore();
  const { tracks, toggleStep } = store.getState();
  const [first, second] = tracks;
  toggleStep(first.id, 0);
  expect(store.getState().tracks[1]).toBe(second);
  store.setState({ tracks: [...store.getState().tracks].reverse() });
  toggleStep(second.id, 0);
  toggleStep(first.id, 0);
  const reordered = store.getState().tracks;
  expect(reordered.at(-2)?.id).toBe(second.id);
  expect(reordered.at(-2)?.steps[0]).toBe(true);
  expect(reordered.at(-1)?.steps[0]).toBe(false);
  expect(createSequencerStore().getState().tracks).toEqual(tracks);
});

test('rejects invalid edits and falls back to 100 BPM for invalid tempo', () => {
  const store = createSequencerStore();
  const { tracks, setTempo, setPitch, toggleStep } = store.getState();
  setTempo(120);
  setTempo(NaN);
  expect(store.getState().tempo).toBe(100);
  for (const pitch of [-48.01, 48.01, 1.001, NaN, Infinity])
    setPitch(tracks[0].id, pitch);
  toggleStep(tracks[0].id, 16);
  toggleStep('unknown', 0);
  expect(store.getState().tracks).toBe(tracks);
});

test('pitch supports cent offsets up to four octaves either side of the original note', () => {
  const store = createSequencerStore();
  const { tracks, setPitch, toggleRecording, editParameter } = store.getState();
  const { id } = tracks[0];
  for (const pitch of [-48, 48, 0.01, -0.29]) {
    setPitch(id, pitch);
    expect(store.getState().tracks[0].pitch).toBe(pitch);
  }
  toggleRecording();
  editParameter(id, 'pitch', 7.13, 12);
  const track = store.getState().tracks[0];
  expect(valueAt(track, 'pitch', 11)).toBe(-0.29);
  expect(valueAt(track, 'pitch', 12)).toBe(7.13);
  expect(valueAt(track, 'pitch', loopTicks)).toBe(-0.29);
});

test.each(['tone', 'decay'] as const)(
  '%s supports independent edits and looping automation from 0 to 100',
  (param) => {
    const store = createSequencerStore();
    const { tracks, editParameter, toggleRecording } = store.getState();
    const { id } = tracks[7];
    for (const value of [-1, 101, NaN, Infinity])
      editParameter(id, param, value, null);
    expect(store.getState().tracks).toBe(tracks);
    editParameter(id, param, 0, null);
    toggleRecording();
    editParameter(id, param, 100, ticksPerStep);
    editParameter(id, param, 101, ticksPerStep);
    const updated = store.getState().tracks;
    expect(updated[0]).toBe(tracks[0]);
    expect(updated[7][param]).toBe(0);
    expect(valueAt(updated[7], param, ticksPerStep)).toBe(100);
    expect(valueAt(updated[7], param, loopTicks)).toBe(0);
  },
);

test('volume and pan apply only to the selected track within mixer limits', () => {
  const store = createSequencerStore();
  const { tracks, setVolumeDb, setPan } = store.getState();
  const { id } = tracks[1];
  setVolumeDb(id, -60);
  setPan(id, -1);
  expect(store.getState().tracks[1]).toMatchObject({ volumeDb: -60, pan: -1 });
  setVolumeDb(id, 0);
  setPan(id, 1);
  expect(store.getState().tracks[1]).toMatchObject({ volumeDb: 0, pan: 1 });
  setVolumeDb(id, -7.5);
  setPan(id, 0.25);
  for (const value of [-61, 2, NaN, Infinity]) {
    setVolumeDb(id, value);
    setPan(id, value);
  }
  expect(store.getState().tracks[1]).toMatchObject({
    volumeDb: -7.5,
    pan: 0.25,
  });
  expect(store.getState().tracks[0]).toBe(tracks[0]);
});

test('soloing multiple tracks preserves independent mute choices', () => {
  const store = createSequencerStore();
  const { tracks, toggleMute, toggleSolo } = store.getState();
  const [first, second] = tracks;
  toggleMute(first.id);
  toggleSolo(first.id);
  toggleSolo(second.id);
  expect(store.getState().tracks[0]).toMatchObject({ mute: true, solo: true });
  expect(store.getState().tracks[1]).toMatchObject({ mute: false, solo: true });
  toggleSolo(first.id);
  toggleSolo(second.id);
  expect(store.getState().tracks[0]).toMatchObject({ mute: true, solo: false });
  toggleMute(first.id);
  expect(store.getState().tracks).toEqual(tracks);
});

test('records sub-step moves as sorted, serializable points and loops them against the base', () => {
  const store = createSequencerStore();
  const { tracks, toggleRecording, editParameter, setVolumeDb, disarm } =
    store.getState();
  const { id } = tracks[0];
  expect(ticksPerStep).toBe(24);
  expect(loopTicks).toBe(384);
  setVolumeDb(id, -6);
  toggleRecording();
  editParameter(id, 'volumeDb', -30, 15);
  editParameter(id, 'volumeDb', -24, 15);
  editParameter(id, 'volumeDb', -12, loopTicks + 7);
  disarm();
  const track = store.getState().tracks[0];
  expect(store.getState().recording).toBe(false);
  expect(track.volumeDb).toBe(-6);
  expect(track.automation.volumeDb).toEqual([
    { tick: 0, value: -6 },
    { tick: 7, value: -12 },
    { tick: 15, value: -24 },
  ]);
  expect(JSON.parse(JSON.stringify(track))).toStrictEqual(track);
  expect(
    [0, 6.99, 7, 15, 383, 384, 391].map((t) => valueAt(track, 'volumeDb', t)),
  ).toEqual([-6, -6, -12, -24, -24, -6, -12]);
  expect(valueAt(track, 'pan', 7)).toBe(0);
});

test('each take replaces only touched lanes and clear restores the original value', () => {
  const store = createSequencerStore();
  const { tracks, toggleRecording, editParameter, clearAutomation } =
    store.getState();
  const [a, b] = tracks;
  toggleRecording();
  editParameter(a.id, 'pan', 0.5, 0);
  editParameter(a.id, 'pitch', 3, 6);
  editParameter(b.id, 'pan', -1, 4);
  const old = store.getState().tracks;
  toggleRecording();
  toggleRecording();
  editParameter(a.id, 'pan', -0.5, 10);
  const latest = store.getState().tracks;
  expect(latest[0].automation.pan).toEqual([
    { tick: 0, value: 0 },
    { tick: 10, value: -0.5 },
  ]);
  expect(old[0].automation.pan).toEqual([{ tick: 0, value: 0.5 }]);
  expect(latest[0].automation.pitch).toBe(old[0].automation.pitch);
  expect(latest[1]).toBe(old[1]);
  clearAutomation(a.id, 'pan');
  expect(valueAt(store.getState().tracks[0], 'pan', 10)).toBe(0);
  expect(store.getState().tracks[0].automation).toEqual({
    pitch: old[0].automation.pitch,
  });
});

test('invalid edits are ignored, and manual moves update the base and suspend only that automation', () => {
  const store = createSequencerStore();
  const { tracks, toggleRecording, editParameter, disarm } = store.getState();
  const { id } = tracks[0];
  toggleRecording();
  editParameter(id, 'pan', 2, 1);
  editParameter(id, 'pitch', 1.505, 1);
  editParameter(id, 'volumeDb', -61, 1);
  for (const tick of [-1, 0.5, NaN, Infinity])
    editParameter(id, 'pan', 1, tick);
  expect(store.getState().tracks).toBe(tracks);
  editParameter(id, 'pan', 0.25, null);
  expect(store.getState().tracks[0]).toMatchObject({
    pan: 0.25,
    automation: {},
  });
  editParameter(id, 'volumeDb', -6, 1);
  editParameter(id, 'pan', 0.8, 2);
  disarm();
  editParameter(id, 'pan', -1, 3);
  const track = store.getState().tracks[0];
  expect(track.pan).toBe(-1);
  expect(Object.keys(track.automation)).toEqual(['volumeDb']);
  expect(track.suspended.pan).toBeDefined();
  expect(valueAt(track, 'pan', 2)).toBe(-1);
  store.getState().resumeAutomation();
  expect(valueAt(store.getState().tracks[0], 'pan', 2)).toBe(0.8);
  editParameter(id, 'pan', 0, null);
  toggleRecording();
  expect(valueAt(store.getState().tracks[0], 'pan', 2)).toBe(0.8);
  disarm();
  editParameter(id, 'pan', 0, null);
  store.getState().clearAutomation(id, 'pan');
  store.getState().resumeAutomation();
  expect(valueAt(store.getState().tracks[0], 'pan', 2)).toBe(0);
});

test('editing before Play sets the new base without recording or retaining the old take', () => {
  const store = createSequencerStore();
  const { tracks, toggleRecording, editParameter, disarm, resumeAutomation } =
    store.getState();
  const { id } = tracks[0];
  toggleRecording();
  editParameter(id, 'pitch', 4, 9);
  disarm();
  toggleRecording();
  editParameter(id, 'pitch', 2, null);
  resumeAutomation();
  editParameter(id, 'pitch', 5, 17);
  expect(store.getState().tracks[0].automation.pitch).toEqual([
    { tick: 0, value: 2 },
    { tick: 17, value: 5 },
  ]);
});

test('every voice starts with the neutral sound design', () => {
  expect(defaultDesign).toEqual({
    shape: 0,
    attack: 1,
    filterType: 0,
    cutoff: 20000,
    resonance: 0,
    drive: 0,
    sweep: 0,
    sweepTime: 80,
  });
  for (const track of createSequencerStore().getState().tracks) {
    expect(designAt(track, null)).toEqual(defaultDesign);
  }
});

test.each([
  ['shape', 0, 3, 0.5],
  ['attack', 1, 200, 1.5],
  ['filterType', 0, 2, 1.5],
  ['cutoff', 20, 20000, 127.5],
  ['resonance', 0, 100, 0.15],
  ['drive', 0, 100, 21.05],
  ['sweep', -48, 48, -12.02],
  ['sweepTime', 1, 500, 60.5],
] as const)(
  '%s validates manual and automated values and loops independently',
  (param, min, max, offStep) => {
    const store = createSequencerStore();
    const { tracks, editParameter, toggleRecording } = store.getState();
    const { id } = tracks[0];
    const invalid = [min - 1, max + 1, offStep, NaN, Infinity];
    for (const value of invalid) editParameter(id, param, value, null);
    expect(store.getState().tracks).toBe(tracks);
    editParameter(id, param, min, null);
    toggleRecording();
    editParameter(id, param, max, ticksPerStep);
    for (const value of invalid) editParameter(id, param, value, ticksPerStep);
    const [first, second] = store.getState().tracks;
    const manual = { ...defaultDesign, [param]: min };
    expect(designAt(first, null)).toEqual(manual);
    expect(designAt(first, ticksPerStep)).toEqual({ ...manual, [param]: max });
    expect(designAt(first, loopTicks)).toEqual(manual);
    expect(designAt(second, ticksPerStep)).toEqual(defaultDesign);
  },
);

test('fractional sweep, drive and resonance preserve exact tenths', () => {
  const store = createSequencerStore();
  const { editParameter, tracks } = store.getState();
  editParameter(tracks[0].id, 'sweep', -2.3, null);
  editParameter(tracks[0].id, 'drive', 57.1, null);
  editParameter(tracks[0].id, 'resonance', 0.3, null);
  expect(designAt(store.getState().tracks[0], null)).toEqual({
    ...defaultDesign,
    sweep: -2.3,
    drive: 57.1,
    resonance: 0.3,
  });
});
