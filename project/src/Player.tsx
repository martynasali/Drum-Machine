import { useLayoutEffect, useRef, useState } from 'react';
import { AudioEngine, createPattern, maxOctave } from './audio/AudioEngine';

export default function Player() {
  const engine = useRef<AudioEngine | null>(null);
  const [bpm, setBpm] = useState(100);
  const validBpm = bpm >= 1 && bpm <= 1000;
  const tempo = validBpm ? bpm : 100;
  const [pattern, setPattern] = useState(createPattern);
  const [error, setError] = useState(false);

  useLayoutEffect(() => {
    engine.current?.update(pattern, tempo);
  }, [pattern, tempo]);

  useLayoutEffect(
    () => () => {
      engine.current?.dispose();
      engine.current = null;
    },
    [],
  );

  async function play() {
    setError(false);
    try {
      engine.current ??= new AudioEngine(pattern, tempo);
      await engine.current.play();
    } catch {
      setError(true);
    }
  }

  function toggle(track: number, step: number) {
    setPattern((current) =>
      current.map((row, index) => {
        if (index !== track) return row;
        const steps = [...row.steps];
        steps[step] = !steps[step];
        return { ...row, steps };
      }),
    );
  }

  function setOctave(track: number, octave: number) {
    if (!Number.isInteger(octave) || octave < 0 || octave > maxOctave) return;
    setPattern((current) =>
      current.map((row, index) => (index === track ? { ...row, octave } : row)),
    );
  }

  return (
    <main className="kontainer">
      <div className="play-pause mygtukas--container">
        <button className="play" onClick={play}>
          Play
        </button>
        <button className="pause" onClick={() => engine.current?.stop()}>
          Stop
        </button>
      </div>
      {error && (
        <p className="text-white" role="alert">
          Could not start audio. Press Play to retry.
        </p>
      )}
      {pattern.map(({ steps }, track) => (
        <div
          key={track}
          role="group"
          aria-label={`Track ${track + 1}`}
          className="mygtukas--container"
        >
          {steps.map((active, step) => (
            <button
              key={step}
              onClick={() => toggle(track, step)}
              aria-pressed={active}
              className={!active ? 'mygtukas' : 'mygtukas-clicked'}
            >
              {step + 1}
            </button>
          ))}
        </div>
      ))}
      <div className="controls">
        <div className="field">
          <label htmlFor="bpm">
            {validBpm ? 'Beats per Minute' : '1000 BPM is max'}
          </label>
          <input
            id="bpm"
            type="number"
            defaultValue={100}
            min={1}
            max={1000}
            onChange={(event) => setBpm(event.currentTarget.valueAsNumber)}
          />
        </div>
        {pattern.map(({ octave }, track) => (
          <div key={track} className="field">
            <label htmlFor={`octave-${track}`}>Octave {track + 1}</label>
            <input
              id={`octave-${track}`}
              type="number"
              min={0}
              max={maxOctave}
              onBlur={(event) => {
                event.currentTarget.value = String(octave);
              }}
              defaultValue={1}
              onChange={(event) =>
                setOctave(track, event.currentTarget.valueAsNumber)
              }
            />
          </div>
        ))}
      </div>
    </main>
  );
}
