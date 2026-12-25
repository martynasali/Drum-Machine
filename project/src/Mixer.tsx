import { memo, useEffect, useEffectEvent, useState } from 'react';
import { Knob } from './Knob';
import { useStore } from 'zustand';
import {
  minVolumeDb,
  maxVolumeDb,
  maxOctave,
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
  volumeDb: {
    label: 'Volume',
    min: minVolumeDb,
    max: maxVolumeDb,
    step: 1,
    defaultValue: 0,
  },
  pan: {
    label: 'Pan',
    min: -1,
    max: 1,
    step: 0.01,
    defaultValue: 0,
    bipolar: true,
  },
  octave: { label: 'Octave', min: 0, max: maxOctave, step: 1, defaultValue: 1 },
};
const parameters: Parameter[] = ['volumeDb', 'pan', 'octave'];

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
        {track.instrument}
      </div>
      {parameters.map((param) => (
        <AutomatedKnob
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

function AutomatedKnob({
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
  const percent = Math.round(Math.abs(value) * 100);
  const direction = value < 0 ? 'Left' : 'Right';
  const display =
    param === 'pan'
      ? value === 0
        ? 'C'
        : direction[0] + percent
      : param === 'volumeDb'
        ? value + ' dB'
        : String(value);
  return (
    <div className="parameter">
      <Knob
        {...control}
        name={name}
        value={value}
        display={display}
        valueText={
          param === 'pan'
            ? value === 0
              ? 'Center'
              : direction + ' ' + percent + '%'
            : display
        }
        onChange={(next) => {
          // Keep the controlled input in sync between animation frames.
          setPlayback(next);
          store.getState().editParameter(track.id, param, next, readTick());
        }}
      />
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
