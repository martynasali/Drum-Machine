# [Drum Machine](https://drum-machine-henna.vercel.app/)

Build a 16-step pattern with four synthesized percussion sounds. Select pads to add beats, adjust tempo and octave, then press Play.

The amber underline follows the current step on every track, including rests. The turquoise glow marks beats you selected. Stop clears the playhead and the next Play starts at step one.

## Mix a pattern

Each mixer row matches the numbered track in the sequencer. Adjust volume from −60 to 0 dB and pan from left to right. **C** means center. Use the arrow keys to fine-tune a focused slider.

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
