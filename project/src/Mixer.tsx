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
      <div className="mix-grid mix-heading">
        <h2>Mixer</h2>
        <span>Volume</span>
        <span>Pan</span>
      </div>
      {ids.map((id, index) => (
        <MixerRow key={id} id={id} store={store} number={index + 1} />
      ))}
    </section>
  );
}

function MixerRow({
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
    <div className="mix-grid mix-row">
      <div className="mix-name">
        <span>{String(number).padStart(2, '0')}</span>
        {instrument}
      </div>
      <label>
        <span>Volume</span>
        <input
          type="range"
          min={minVolumeDb}
          max={maxVolumeDb}
          value={volumeDb}
          aria-label={track + ' volume'}
          aria-valuetext={volumeDb + ' dB'}
          onChange={(event) =>
            actions.setVolumeDb(id, event.currentTarget.valueAsNumber)
          }
        />
        <b>{volumeDb} dB</b>
      </label>
      <label>
        <span>Pan</span>
        <input
          type="range"
          className="pan"
          min={-1}
          max={1}
          step={0.01}
          value={pan}
          aria-label={track + ' pan'}
          aria-valuetext={
            pan === 0 ? 'Center' : direction + ' ' + percent + '%'
          }
          onChange={(event) =>
            actions.setPan(id, event.currentTarget.valueAsNumber)
          }
        />
        <b>{pan === 0 ? 'C' : direction[0] + percent}</b>
      </label>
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
