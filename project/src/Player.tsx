import { Mixer } from './Mixer';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { AudioEngine } from './audio/AudioEngine';
import {
  createSequencerStore,
  maxOctave,
  type SequencerStore,
  type Track,
} from './store/sequencerStore';

export default function Player() {
  const [store] = useState(createSequencerStore);
  return <Sequencer store={store} />;
}

type StoreProps = { store: SequencerStore };
type RowProps = StoreProps & { id: Track['id']; number: number };

function PlaybackGrid({ store, ids }: StoreProps & { ids: string[] }) {
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const engine = useRef<AudioEngine | null>(null);
  const [error, setError] = useState(false);

  useLayoutEffect(() => {
    const unsubscribe = store.subscribe(({ tracks, tempo }) => {
      engine.current?.update(tracks, tempo);
    });
    return () => {
      unsubscribe();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [store]);

  async function play() {
    setError(false);
    try {
      const { tracks, tempo } = store.getState();
      engine.current ??= new AudioEngine(tracks, tempo, setCurrentStep);
      await engine.current.play();
    } catch {
      setError(true);
    }
  }

  return (
    <>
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
      {ids.map((id, index) => (
        <TrackRow
          key={id}
          store={store}
          id={id}
          number={index + 1}
          currentStep={currentStep}
        />
      ))}
    </>
  );
}

function TrackRow({
  store,
  id,
  number,
  currentStep,
}: RowProps & { currentStep: number | null }) {
  const steps = useStore(
    store,
    (state) => state.tracks.find((track) => track.id === id)?.steps,
  );
  return (
    <div
      role="group"
      aria-label={`Track ${number}`}
      className="mygtukas--container"
    >
      {steps?.map((active, step) => (
        <StepPad
          key={step}
          store={store}
          id={id}
          step={step}
          active={active}
          current={step === currentStep}
        />
      ))}
    </div>
  );
}

// Only the previous and current pads need to re-render on each tick.
const StepPad = memo(function StepPad({
  store,
  id,
  step,
  active,
  current,
}: StoreProps & {
  id: Track['id'];
  step: number;
  active: boolean;
  current: boolean;
}) {
  return (
    <button
      onClick={() => store.getState().toggleStep(id, step)}
      aria-pressed={active}
      aria-current={current ? 'step' : undefined}
      className={active ? 'mygtukas-clicked' : 'mygtukas'}
    >
      {step + 1}
    </button>
  );
});

// Only unfinished or invalid input needs local state. A store edit supersedes it.
function useNumberDraft(value: number | undefined) {
  const [draft, setDraft] = useState<{ text: string; saved: number }>();
  if (draft && draft.saved !== value) setDraft(undefined);
  return [draft?.text, setDraft] as const;
}

function Tempo({ store }: StoreProps) {
  const tempo = useStore(store, (state) => state.tempo);
  const [draft, setDraft] = useNumberDraft(tempo);
  return (
    <div className="field">
      <label htmlFor="bpm">
        {draft === undefined ? 'Beats per Minute' : '1000 BPM is max'}
      </label>
      <input
        id="bpm"
        type="number"
        value={draft ?? tempo}
        min={1}
        max={1000}
        onChange={(event) => {
          const bpm = event.currentTarget.valueAsNumber;
          store.getState().setTempo(bpm);
          const saved = store.getState().tempo;
          setDraft(
            bpm === saved
              ? undefined
              : { text: event.currentTarget.value, saved },
          );
        }}
      />
    </div>
  );
}

function Octave({ store, id, number }: RowProps) {
  const octave = useStore(
    store,
    (state) => state.tracks.find((track) => track.id === id)?.octave,
  );
  const [draft, setDraft] = useNumberDraft(octave);
  if (octave === undefined) return null;
  return (
    <div className="field">
      <label htmlFor={`octave-${id}`}>Octave {number}</label>
      <input
        id={`octave-${id}`}
        type="number"
        min={0}
        max={maxOctave}
        onBlur={() => setDraft(undefined)}
        value={draft ?? octave}
        onChange={(event) => {
          const { value, valueAsNumber, validity } = event.currentTarget;
          if (!value || !validity.valid) {
            setDraft({ text: value, saved: octave });
            return;
          }
          setDraft(undefined);
          store.getState().setOctave(id, valueAsNumber);
        }}
      />
    </div>
  );
}

export function Sequencer({ store }: StoreProps) {
  const ids = useStore(
    store,
    useShallow((state) => state.tracks.map((track) => track.id)),
  );
  return (
    <main className="kontainer">
      <PlaybackGrid store={store} ids={ids} />
      <div className="controls">
        <Tempo store={store} />
        {ids.map((id, index) => (
          <Octave key={id} store={store} id={id} number={index + 1} />
        ))}
      </div>
      <Mixer store={store} ids={ids} />
    </main>
  );
}
