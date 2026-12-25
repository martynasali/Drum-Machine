import { expect, test } from 'vitest';
import { createSequencerStore } from './sequencerStore';

test('preserves the original voices and serializes the edited song as data', () => {
  const store = createSequencerStore();
  const { tracks, toggleStep, setTempo, setOctave } = store.getState();
  expect(
    tracks.map(({ instrument, baseOctave }) => [instrument, baseOctave]),
  ).toEqual([
    ['membrane', 1],
    ['membrane', 2],
    ['metal', 3],
    ['pluck', 2],
  ]);
  expect(new Set(tracks.map((t) => t.id)).size).toBe(4);
  for (const track of tracks) {
    expect(track).toMatchObject({
      octave: 1,
      steps: Array(16).fill(false),
      volumeDb: 0,
      pan: 0,
      mute: false,
      solo: false,
    });
  }
  toggleStep(tracks[2].id, 15);
  setOctave(tracks[2].id, 3);
  setTempo(140);
  const state = store.getState();
  expect(state.tempo).toBe(140);
  expect(state.tracks[2].octave).toBe(3);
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
  expect(reordered[2].id).toBe(second.id);
  expect(reordered[2].steps[0]).toBe(true);
  expect(reordered[3].steps[0]).toBe(false);
  expect(createSequencerStore().getState().tracks).toEqual(tracks);
});

test('rejects invalid edits and falls back to 100 BPM for invalid tempo', () => {
  const store = createSequencerStore();
  const { tracks, setTempo, setOctave, toggleStep } = store.getState();
  setTempo(120);
  setTempo(NaN);
  expect(store.getState().tempo).toBe(100);
  setOctave(tracks[0].id, 1.5);
  setOctave(tracks[0].id, 6);
  toggleStep(tracks[0].id, 16);
  toggleStep('unknown', 0);
  expect(store.getState().tracks).toBe(tracks);
});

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
