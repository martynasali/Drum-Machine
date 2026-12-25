import { Mixer, SoundEditor } from './Mixer';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { AudioEngine } from './audio/AudioEngine';
import {
  createSequencerStore,
  instrumentNames,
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
  const recording = useStore(store, (state) => state.recording);
  const readTick = useCallback(() => engine.current?.getLoopTick() ?? null, []);
  const [editing, setEditing] = useState<string>();
  const [error, setError] = useState(false);

  useLayoutEffect(() => {
    const unsubscribe = store.subscribe(({ tracks, tempo }, previous) => {
      if (tracks === previous.tracks && tempo === previous.tempo) return;
      engine.current?.update(tracks, tempo);
    });
    return () => {
      unsubscribe();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [store]);

  async function startAudio(previewId?: string) {
    setError(false);
    try {
      if (!previewId) store.getState().resumeAutomation();
      const { tracks, tempo } = store.getState();
      engine.current ??= new AudioEngine(tracks, tempo, setCurrentStep);
      if (previewId) await engine.current.preview(previewId);
      else await engine.current.play();
    } catch {
      if (!previewId) store.getState().disarm();
      setError(true);
    }
  }

  return (
    <>
      <div className="play-pause">
        <button className="play" onClick={() => startAudio()}>
          Play
        </button>
        <button
          className="pause"
          onClick={() => {
            engine.current?.stop();
            store.getState().disarm();
          }}
        >
          Stop
        </button>
        <button
          className="record"
          aria-pressed={recording}
          onClick={store.getState().toggleRecording}
          aria-label="Record"
        >
          {recording
            ? currentStep === null
              ? 'Armed'
              : 'Recording'
            : 'Record'}
        </button>
        <Tempo store={store} />
      </div>
      {error && !editing && (
        <p className="text-white" role="alert">
          Could not start audio. Press Play to retry.
        </p>
      )}
      <div className="mix-heading pattern-heading">
        <h2>Sequencer</h2>
        <p>Select a drum name to shape its sound</p>
      </div>
      <div className="pattern">
        {ids.map((id, index) => (
          <TrackRow
            key={id}
            store={store}
            id={id}
            number={index + 1}
            currentStep={currentStep}
            onEdit={setEditing}
          />
        ))}
      </div>
      {editing && (
        <SoundEditor
          store={store}
          id={editing}
          number={ids.indexOf(editing) + 1}
          playing={currentStep !== null}
          readTick={readTick}
          onPreview={() => startAudio(editing)}
          onClose={() => {
            setEditing(undefined);
            setError(false);
          }}
          error={error}
        />
      )}
      <Mixer
        store={store}
        ids={ids}
        readTick={readTick}
        playing={currentStep !== null}
      />
    </>
  );
}

function TrackRow({
  store,
  id,
  number,
  currentStep,
  onEdit,
}: RowProps & { currentStep: number | null; onEdit: (id: string) => void }) {
  const instrument = useStore(
    store,
    (state) => state.tracks.find((track) => track.id === id)?.instrument,
  );
  const name = instrument && instrumentNames[instrument];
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
      <button
        className="edit-voice"
        aria-label={'Edit ' + name}
        aria-haspopup="dialog"
        onClick={() => onEdit(id)}
      >
        {name}
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <path d="M2 5h3m4 0h5M2 11h6m4 0h2" />
          <circle cx="7" cy="5" r="2" />
          <circle cx="10" cy="11" r="2" />
        </svg>
      </button>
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
      onFocus={(event) => {
        // Keep keyboard focus clear of the sticky drum names on narrow screens.
        const pad = event.currentTarget;
        if (pad.matches(':focus-visible'))
          pad.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }}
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

export function Sequencer({ store }: StoreProps) {
  const ids = useStore(
    store,
    useShallow((state) => state.tracks.map((track) => track.id)),
  );
  return (
    <main className="kontainer">
      <PlaybackGrid store={store} ids={ids} />
    </main>
  );
}
