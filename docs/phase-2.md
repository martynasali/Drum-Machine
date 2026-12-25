# Phase 2 · Playback and mixing

**Phase 2 goal.** Musicians should be able to edit a running pattern, mix individual tracks and see which step is sounding without losing their place.

## Before the audio engine extraction

[Player.tsx](../project/src/Player.tsx) owned the grid, synths and playback. It rebuilt all four sequences whenever a pad changes. Editing any octave replaced that instrument with a membrane synth, including the metal and pluck tracks.

Preserve the four 16-step rows, 100 BPM default, eighth-note steps, starting sounds and responsive layout. Keep the two membrane voices, metal voice and pluck voice in that order. Compare the sound before and after each change using the same pattern.

## Proposed build order

Each row is a separately testable PR against updated `master`.

| PR               | Responsibility                                        | Depends on                   |
| ---------------- | ----------------------------------------------------- | ---------------------------- |
| 1 · Audio engine | Tone.js scheduling, instruments and resource lifetime | Existing grid                |
| 2 · Track state  | Typed track definitions and a Zustand store           | Audio engine                 |
| 3 · Mixer        | Per-track gain, stereo pan, mute and solo             | Audio engine and track state |
| 4 · Playhead     | Highlight the step scheduled by the audio clock       | Audio engine and track state |

## Boundaries and acceptance criteria

### 1. Audio engine

Move Tone.js ownership into `project/src/audio/`. React sends edits and transport commands. The engine starts audio on a user gesture and reads the latest pattern at each scheduled step.

- At 120 BPM, 16 eighth notes loop in four seconds. Editing a future pad or changing tempo during playback preserves position. Verify that unchanged hits never double or disappear.
- Change the pitch on each track. Its instrument type stays the same and other tracks remain unchanged.
- Repeated Play clicks produce one sequence. Stop prevents new hits, lets release tails decay and resets the next Play to step one. Unmounting releases scheduled callbacks, subscriptions and audio nodes.

### 2. Track state

Each player has its own Zustand store. To change the initial kit, edit the track definitions in [sequencerStore.ts](../project/src/store/sequencerStore.ts). Give each track a unique, stable ID. A track keeps its voice when it moves to a different row. Changing its instrument replaces that voice. Each track also owns its mixer settings. The engine reuses its output channel across edits and instrument changes.

Keep serializable track data in `project/src/store/` with stable IDs, instrument kind, pitch settings, ordered steps and mix values. React components subscribe to the values they display. An adapter passes edits to the engine. Keep Tone.js objects and clock ticks outside Zustand.

- Toggle the same step on two tracks independently. Changing track order in a test preserves each track's pattern and instrument by ID.
- Round-trip the pattern and track settings through JSON and verify equality. A tempo edit updates the engine without recreating instruments.

### 3. Mixer

Route each instrument through its own channel. Start at unity gain, centered pan, mute off and solo off.

- With one track playing, lowering gain reduces measured output. Panning fully left or right favors the corresponding channel. Another track's settings stay unchanged.
- Verify mute, multiple solos and their interaction using the agreed rule below. Clearing all solos restores the previous mute choices.
- Every mixer control has a track-specific accessible name, visible focus and keyboard operation.

### 4. Playhead

Use Tone.js draw scheduling to publish the step at its audio time. React renders the highlight independently of pad selection.

- In a foreground browser at 120 BPM, verify the highlighted step follows the scheduled index through two loops, including rests and the transition from 16 to 1.
- Change tempo mid-loop. The highlight stays aligned with the next scheduled steps. Stop clears the highlight and queued updates cannot restore it. Pad selection and keyboard focus remain intact.

## Verification

Run from `project/` after installing dependencies. Use Vitest under `src/` for deterministic scheduling, state and routing checks. Extend the [Playwright regression](../project/e2e/sequencer.spec.ts) for real audio, controls and playhead behavior. The browser test command builds the production bundle first.

```sh
npm run lint
npm run format:check
npm test
npm run test:e2e
```

Check desktop and mobile layouts and listen to each instrument. Signal measurements alone cannot establish that the timbre is unchanged.

## Agreed behavior

- Pitch transposes each track relative to its starting note. At 0, the tracks play C1, C2, C3 and C2. At +12, each plays one octave higher. The range is −48 to +48 semitones with cent precision. Keep the instrument and pitch envelope unchanged.
- In the mixer, mute takes priority over solo. Multiple tracks can be soloed together. When any solo is active, only soloed, unmuted tracks are audible. Clearing solo preserves mute choices.

## Deferred

Velocity, swing, variable lengths, multiple patterns, sample import, project persistence and a visual redesign belong to later phases.
