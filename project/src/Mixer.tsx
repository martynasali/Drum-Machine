import { Knob } from './Knob';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import {
  minVolumeDb,
  maxVolumeDb,
  type SequencerStore,
} from './store/sequencerStore';
import './mixer.css';

type Props = { store: SequencerStore; ids: string[] };

export function Mixer({ store, ids }: Props) {
  return (
    <section className="mixer" aria-label="Mixer">
      <div className="mix-heading">
        <h2>Mixer</h2>
        <p>Drag up or down · Shift for fine control · Double-click to reset</p>
      </div>
      <div className="mix-channels">
        {ids.map((id, index) => (
          <MixerChannel key={id} id={id} store={store} number={index + 1} />
        ))}
      </div>
    </section>
  );
}

function MixerChannel({
  store,
  id,
  number,
}: {
  store: SequencerStore;
  id: string;
  number: number;
}) {
  const settings = useStore(
    store,
    useShallow(({ tracks }) => {
      const track = tracks.find((t) => t.id === id);
      if (!track) return;
      const { instrument, volumeDb, pan, mute, solo } = track;
      return { instrument, volumeDb, pan, mute, solo };
    }),
  );
  if (!settings) return null;
  const { instrument, volumeDb, pan, mute, solo } = settings;
  const track = 'Track ' + number;
  const percent = Math.round(Math.abs(pan) * 100);
  const direction = pan < 0 ? 'Left' : 'Right';
  const actions = store.getState();
  return (
    <div className="mix-channel">
      <div className="mix-name">
        <span>{String(number).padStart(2, '0')}</span>
        {instrument}
      </div>
      <Knob
        label="Volume"
        name={track + ' volume'}
        min={minVolumeDb}
        max={maxVolumeDb}
        step={1}
        value={volumeDb}
        display={volumeDb + ' dB'}
        defaultValue={0}
        onChange={(value) => actions.setVolumeDb(id, value)}
      />
      <Knob
        label="Pan"
        name={track + ' pan'}
        min={-1}
        max={1}
        step={0.01}
        value={pan}
        display={pan === 0 ? 'C' : direction[0] + percent}
        valueText={pan === 0 ? 'Center' : direction + ' ' + percent + '%'}
        defaultValue={0}
        bipolar
        onChange={(value) => actions.setPan(id, value)}
      />
      <div className="mix-switches">
        <button
          className="mute"
          aria-label={track + ' mute'}
          aria-pressed={mute}
          onClick={() => actions.toggleMute(id)}
        >
          Mute
        </button>
        <button
          className="solo"
          aria-label={track + ' solo'}
          aria-pressed={solo}
          onClick={() => actions.toggleSolo(id)}
        >
          Solo
        </button>
      </div>
    </div>
  );
}
