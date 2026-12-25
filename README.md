# [Drum Machine](https://drum-machine-henna.vercel.app/)

Build a 16-step pattern with four synthesized percussion sounds. Select pads to add beats, adjust tempo and octave, then press Play.

The amber underline follows the current step on every track, including rests. The turquoise glow marks beats you selected. Stop clears the playhead and the next Play starts at step one.

## Record knob automation

Press **Record** to arm, then **Play**, or turn Record on while the pattern runs. Move any track’s volume, pan or octave knob. Press Record again to finish the take and keep listening. Stop disarms recording and returns the controls to their manual settings. Play repeats the automation with the pattern.

- Each new take replaces only the knobs you move. The other recordings keep playing.
- Moving an automated knob with Record off pauses its automation until you press Play or Record. **Clear ×** under a knob deletes only that knob’s recording.
- Each of the 16 steps has 24 recording positions. Values hold until the next change. Octave affects the next triggered note.
- This records knob movements in memory. Reloading the page clears the pattern and automation.

## Mix a pattern

Each mixer channel matches a numbered track. Drag a knob up to increase its value or down to decrease it. Hold Shift for finer control, or use the arrow keys. Double-click to reset volume to 0 dB, pan to center (**C**), or octave to 1. Volume ranges from −60 to 0 dB. Pan runs from L100 to R100. Click a value to enter whole dB or a pan percentage (negative for left). Press Enter to apply or Escape to cancel.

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
