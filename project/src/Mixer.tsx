import { VoiceWaveform } from './VoiceWaveform';
import {
  memo,
  useLayoutEffect,
  useRef,
  useEffect,
  useEffectEvent,
  useState,
} from 'react';
import { Knob } from './Knob';
import { useStore } from 'zustand';
import {
  designRanges,
  instrumentNames,
  minVolumeDb,
  maxVolumeDb,
  minPitch,
  maxPitch,
  valueAt,
  type SequencerStore,
  type Parameter,
  type Track,
} from './store/sequencerStore';
import './mixer.css';

type Clock = { playing: boolean; readTick: () => number | null };
type Props = Clock & { store: SequencerStore; ids: string[] };

export const Mixer = memo(function Mixer({
  store,
  ids,
  playing,
  readTick,
}: Props) {
  const recording = useStore(store, (state) => state.recording);
  return (
    <section className="mixer" aria-label="Mixer">
      <div className="mix-heading">
        <h2>Mixer</h2>
        <p>
          {recording
            ? playing
              ? 'Move a knob to record · Press Record again to finish'
              : 'Press Play to start recording knob movements'
            : 'Drag up or down · Shift for fine control · Double-click to reset'}
        </p>
      </div>
      <div className="mix-channels">
        {ids.map((id, index) => (
          <MixerChannel
            key={id}
            id={id}
            store={store}
            number={index + 1}
            playing={playing}
            readTick={readTick}
          />
        ))}
      </div>
    </section>
  );
});

const controls = {
  shape: { label: 'Oscillator', ...designRanges.shape },
  filterType: { label: 'Filter', ...designRanges.filterType },
  attack: { label: 'Attack', ...designRanges.attack },
  cutoff: { label: 'Cutoff', ...designRanges.cutoff },
  resonance: { label: 'Resonance', ...designRanges.resonance },
  drive: { label: 'Drive', ...designRanges.drive },
  sweep: { label: 'Sweep', ...designRanges.sweep },
  sweepTime: { label: 'Sweep time', ...designRanges.sweepTime },
  tone: { label: 'Tone', min: 0, max: 100, step: 0.1, defaultValue: 50 },
  decay: { label: 'Decay', min: 0, max: 100, step: 0.1, defaultValue: 50 },
  volumeDb: {
    label: 'Volume',
    min: minVolumeDb,
    max: maxVolumeDb,
    step: 0.1,
    defaultValue: 0,
  },
  pan: {
    label: 'Pan',
    min: -1,
    max: 1,
    step: 0.001,
    defaultValue: 0,
  },
  pitch: {
    label: 'Pitch',
    min: minPitch,
    max: maxPitch,
    step: 0.01,
    defaultValue: 0,
  },
};
const parameters: Parameter[] = ['volumeDb', 'pan', 'pitch'];

function MixerChannel({
  store,
  id,
  number,
  playing,
  readTick,
}: Clock & { store: SequencerStore; id: string; number: number }) {
  const track = useStore(store, (state) =>
    state.tracks.find((t) => t.id === id),
  );
  if (!track) return null;
  const actions = store.getState();
  return (
    <div className="mix-channel">
      <div className="mix-name">
        <span>{String(number).padStart(2, '0')}</span>
        {instrumentNames[track.instrument]}
      </div>
      {parameters.map((param) => (
        <AutomatedControl
          key={param}
          track={track}
          param={param}
          number={number}
          store={store}
          playing={playing}
          readTick={readTick}
        />
      ))}
      <div className="mix-switches">
        <button
          className="mute"
          aria-label={'Track ' + number + ' mute'}
          aria-pressed={track.mute}
          onClick={() => actions.toggleMute(id)}
        >
          Mute
        </button>
        <button
          className="solo"
          aria-label={'Track ' + number + ' solo'}
          aria-pressed={track.solo}
          onClick={() => actions.toggleSolo(id)}
        >
          Solo
        </button>
      </div>
    </div>
  );
}

function AutomatedControl({
  store,
  track,
  param,
  number,
  playing,
  readTick,
}: Clock & {
  store: SequencerStore;
  track: Track;
  param: Parameter;
  number: number;
}) {
  const control = controls[param];
  const name = 'Track ' + number + ' ' + control.label.toLowerCase();
  const suspended = !!track.suspended[param];
  const automated = !!track.automation[param];
  const [playback, setPlayback] = useState<number>();
  // The animation samples the audio clock. It never writes to the recording.
  const sample = useEffectEvent(() => {
    const tick = readTick();
    if (tick !== null) setPlayback(valueAt(track, param, tick));
  });
  useEffect(() => {
    if (!playing || !automated) return;
    let frame: number;
    function draw() {
      sample();
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [playing, automated]);
  const value =
    playing && automated ? (playback ?? track[param]) : track[param];
  function change(next: number) {
    // Keep the controlled input in sync between animation frames.
    setPlayback(next);
    store.getState().editParameter(track.id, param, next, readTick());
  }
  return (
    <div className="parameter">
      {param === 'shape' || param === 'filterType' ? (
        <label className="design-choice">
          {control.label}
          <select
            aria-label={name}
            value={value}
            onChange={(event) => change(Number(event.target.value))}
          >
            {choices[param].map((option, i) => (
              <option key={option} value={i}>
                {option}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <Knob
          {...control}
          param={param}
          name={name}
          value={value}
          onChange={change}
        />
      )}
      {suspended && <span className="lane-status">Paused</span>}
      {(automated || suspended) && (
        <button
          className="clear-lane"
          aria-label={'Clear ' + name + ' automation'}
          title={
            suspended
              ? 'Overridden until Play · Clear automation'
              : 'Clear recorded automation'
          }
          onClick={() => store.getState().clearAutomation(track.id, param)}
        >
          Clear ×
        </button>
      )}
    </div>
  );
}

const choices = {
  shape: ['Sine', 'Triangle', 'Sawtooth', 'Square'],
  filterType: ['Low-pass', 'High-pass', 'Band-pass'],
};

const soundParameters: Parameter[] = [
  'pitch',
  'sweep',
  'sweepTime',
  'attack',
  'decay',
  'tone',
  'cutoff',
  'resonance',
  'drive',
];

export function SoundEditor({
  store,
  id,
  number,
  readTick,
  playing,
  onPreview,
  onClose,
  error,
}: Clock & {
  store: SequencerStore;
  id: string;
  number: number;
  onPreview: () => void;
  onClose: () => void;
  error: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const track = useStore(store, (state) =>
    state.tracks.find((t) => t.id === id),
  );
  const otherSolo = useStore(store, (state) =>
    state.tracks.some((t) => t.solo && t.id !== id),
  );
  const recording = useStore(store, (state) => state.recording);
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  if (!track) return null;
  const name = instrumentNames[track.instrument];
  const renderControl = (param: Parameter) => (
    <AutomatedControl
      key={param}
      track={track}
      param={param}
      number={number}
      store={store}
      playing={playing}
      readTick={readTick}
    />
  );
  const silent = track.mute || (otherSolo && !track.solo);
  return (
    <dialog
      ref={dialog}
      className="sound-editor"
      aria-labelledby="voice-name"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="editor-body">
        <header>
          <div>
            <p className="editor-label">
              Sound editor · {String(number).padStart(2, '0')}
            </p>
            <h2 id="voice-name">{name}</h2>
          </div>
          <button className="done" onClick={onClose}>
            Done
          </button>
        </header>
        <div className="editor-content">
          <VoiceWaveform track={track} readTick={readTick} />
          <div className="design-choices">
            {track.instrument === 'clap' ? (
              <div className="design-choice">
                Source<span>Noise bursts</span>
              </div>
            ) : (
              renderControl('shape')
            )}
            {renderControl('filterType')}
          </div>
          {track.filterType !== 0 &&
            track.cutoff > 10000 &&
            !track.automation.cutoff && (
              <p className="filter-hint" role="status">
                Very high cutoff can silence this drum. Try lowering Cutoff to
                500 Hz.
              </p>
            )}
          <div className="sound-controls">
            {soundParameters.map(renderControl)}
          </div>
          <p className="editor-hint">
            {recording && playing
              ? 'Recording sound changes'
              : 'Sweep sets the starting pitch offset. Sweep time controls how fast it returns.'}
          </p>
        </div>
        <footer>
          {error && (
            <p role="alert">Could not start audio. Try Preview again.</p>
          )}
          <button
            className="preview"
            aria-label={'Preview ' + name}
            onClick={onPreview}
            disabled={silent}
          >
            {silent
              ? track.mute
                ? 'Track muted'
                : 'Another track is soloed'
              : '▶  Preview ' + name}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
