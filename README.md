# [Drum Machine](https://drum-machine-henna.vercel.app/)

Build a 16-step pattern with eight synthesized percussion sounds. Select pads to add beats, adjust tempo and pitch, then press Play.

The amber underline follows the current step on every track, including rests. The turquoise fill marks beats you selected. Stop clears the playhead and the next Play starts at step one.

## Shape a sound

Click a drum name to open its sound editor. Use **Preview** to hear a single hit without adding a step or starting playback. Adjust **Pitch** to tune it, **Tone** to shape its brightness and **Decay** to shorten or lengthen the tail. The waveform shows a synthesized hit with the current settings. Changes apply immediately to new hits. Choose **Done** or press Escape to return to the grid.

### Sound design

- **Oscillator** changes the pitched parts of the sound. Try a sine for a round kick or a square wave for more harmonics. The clap uses noise bursts only.
- **Sweep** adds a pitch envelope to the instrument. A positive offset starts high and falls. A negative offset rises. **Sweep time** sets how long it takes to return to the original tuning. Try +12 st over 40 ms on the kick.
- **Attack** controls the rise from silence. Increase it to soften the initial hit.
- **Filter** offers low-pass, high-pass and band-pass modes. Drag **Cutoff** to sweep the frequency, or type an exact value in Hz. Start near 500 Hz when switching to high-pass. **Resonance** emphasizes the cutoff region.
- **Drive** adds distortion after the filter.

The kit generates every hit from oscillators and filtered noise in Web Audio. Kick and tom use a falling pitch, snare combines a tuned body with noise, and clap layers staggered bursts. The two hats combine noise with metallic harmonics. A closed hat cuts off a ringing open hat. Rimshot combines short resonances with a click, and Percussion produces a bell sound.

On narrow screens, swipe the grid sideways to reach all 16 steps. Drum names stay in place.

## Record knob automation

Press **Record** to arm, then **Play**, or turn Record on while the pattern runs. Move a mixer knob or change any control in the sound editor, including the oscillator and filter menus. Press Record again to finish the take and keep listening. Stop disarms recording and returns the controls to their manual settings. Play repeats the automation with the pattern.

- Each new take replaces only the knobs you move. The other recordings keep playing.
- Moving an automated knob with Record off pauses its automation until you press Play or Record. **Clear ×** under a knob deletes only that knob’s recording.
- Each of the 16 steps has 24 recording positions. Values hold until the next change. Each hit uses the sound settings at its step.
- This records knob movements in memory. Reloading the page clears the pattern and automation.

## Mix a pattern

Each mixer channel matches a numbered track. Drag up or down, or use the arrow keys. Hold Shift while dragging for finer control. Click a value to type it, then press Enter to apply or Escape to cancel. Double-click a knob to reset it.

- **Pitch** starts at 0 (12 o’clock), the track’s original note. Drag or use the arrow keys to move in semitones (st). Hold Shift to tune in cents, where 100 cents equals one semitone. Enter `-0.25` to lower a drum by 25 cents or `+12` to raise it one octave. The dial spans four octaves in each direction (−48 to +48 semitones).
- **Volume** runs from −60 to 0 dB in 0.1 dB steps and resets to 0 dB.
- **Pan** runs from L100 to R100 in 0.1% steps and resets to center (**C**). Enter a negative value to pan left.

**Mute** silences a track without changing its volume. **Solo** lets you hear one or more tracks together. Muted tracks stay silent even when soloed. Clear all solos to return to the previous mix.

## Run locally

Use Node.js 24.15 or newer in the 24.x line, or another version supported by [package.json](project/package.json).

```sh
cd project
npm ci
npm start
```

Open [localhost:3000](http://localhost:3000). See the [development guide](project/README.md) for tests and production builds.

## Contributing

See the [engineering workflow](AGENTS.md) for checks and review guidance. The [Phase 2 proposal](docs/phase-2.md) describes the planned audio engine, track controls and playhead.
