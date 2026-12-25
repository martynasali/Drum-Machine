import { useState, useEffect, useRef } from 'react';
import {
  MembraneSynth,
  MetalSynth,
  PluckSynth,
  getTransport,
  Sequence,
  start,
} from 'tone';

const synth = {
  pitchDecay: 0.05,
  octaves: 4,
  oscillator: {
    type: 'fmsine' as const,
    phase: 140,
    modulationType: 'sine' as const,
    modulationIndex: 0.8,
    partials: [1],
  },
  envelope: {
    attack: 0.01,
    decay: 0.74,
    sustain: 0.71,
    release: 0.05,
    attackCurve: 'exponential' as const,
  },
};

const notes = ['C1', 'C2', 'C3', 'C2'] as const;
type Step = (typeof notes)[number] | null;
type Instrument = MembraneSynth | MetalSynth | PluckSynth;

export default function Player() {
  const instruments = useRef<Instrument[]>([]);
  const [playing, setPlaying] = useState(false);
  const [bpm, setBpm] = useState(100);
  const validBpm = bpm >= 1 && bpm <= 1000;
  const tempo = validBpm ? bpm : 100;
  const [pattern, setPattern] = useState(() =>
    notes.map(() => Array<Step>(16).fill(null)),
  );

  useEffect(() => {
    instruments.current = [
      new MembraneSynth(synth).toDestination(),
      new MembraneSynth(synth).toDestination(),
      new MetalSynth(synth).toDestination(),
      new PluckSynth().toDestination(),
    ];
    return () => {
      for (const instrument of instruments.current) instrument.dispose();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const sequences = pattern.map((steps, track) =>
      new Sequence<Step>((time, note) => {
        if (note !== null)
          instruments.current[track].triggerAttackRelease(note, 0.3, time);
      }, steps).start(0),
    );
    return () => {
      for (const sequence of sequences) sequence.dispose();
    };
  }, [pattern, playing]);

  useEffect(() => {
    if (playing) getTransport().bpm.value = tempo;
  }, [playing, tempo]);

  useEffect(() => {
    if (!playing) return;
    const transport = getTransport();
    transport.start();
    return () => {
      transport.stop();
    };
  }, [playing]);

  function toggle(track: number, step: number) {
    setPattern((current) => {
      const updated = [...current];
      const steps = [...current[track]];
      steps[step] = steps[step] === null ? notes[track] : null;
      updated[track] = steps;
      return updated;
    });
  }

  function setOctave(track: number, octaves: number) {
    if (!Number.isFinite(octaves) || octaves < 0) return;
    // The original controls switch even the metal and pluck tracks to a membrane synth.
    instruments.current[track].dispose();
    instruments.current[track] = new MembraneSynth({
      ...synth,
      octaves,
    }).toDestination();
  }

  return (
    <main className="kontainer">
      <div className="play-pause mygtukas--container">
        <button
          className="play"
          onClick={() => {
            void start();
            setPlaying(true);
          }}
        >
          Play
        </button>
        <button className="pause" onClick={() => setPlaying(false)}>
          Stop
        </button>
      </div>
      {pattern.map((steps, track) => (
        <div
          key={track}
          role="group"
          aria-label={`Track ${track + 1}`}
          className="mygtukas--container"
        >
          {steps.map((note, step) => (
            <button
              key={step}
              onClick={() => toggle(track, step)}
              aria-pressed={note !== null}
              className={note === null ? 'mygtukas' : 'mygtukas-clicked'}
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
        {notes.map((_, track) => (
          <div key={track} className="field">
            <label htmlFor={`octave-${track}`}>Octave {track + 1}</label>
            <input
              id={`octave-${track}`}
              type="number"
              min={0}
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
