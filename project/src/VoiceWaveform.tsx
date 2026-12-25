import { useEffect, useEffectEvent, useState } from 'react';
import { renderVoice } from './audio/DrumVoice';
import { designAt, valueAt, type Track } from './store/sequencerStore';

// Peak pairs preserve transients even when many samples share a pixel.
function waveform(
  samples: Float32Array,
  instrument: Track['instrument'],
  attackMs: number,
) {
  let peak = 0;
  // Keep the time axis fixed as Decay changes. Zoom in on shorter voices.
  const seconds = {
    closedHat: 0.12,
    rimshot: 0.14,
    snare: 0.35,
    clap: 0.4,
    openHat: 0.8,
    kick: 0.65,
    tom: 0.75,
    percussion: 0.6,
  };
  // Reserve room for the attack before the decay window, including on short hats.
  const span = Math.floor(
    samples.length * Math.min(1, seconds[instrument] + attackMs / 1000),
  );
  for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const scale = 45 / Math.max(0.01, peak);
  const points: string[] = [];
  for (let x = 0; x < 600; x++) {
    let lo = 1,
      hi = -1;
    for (
      let i = Math.floor((x * span) / 600);
      i < Math.floor(((x + 1) * span) / 600);
      i++
    ) {
      lo = Math.min(lo, samples[i]);
      hi = Math.max(hi, samples[i]);
    }
    points.push(
      x + ',' + (50 - hi * scale).toFixed(1),
      x + ',' + (50 - lo * scale).toFixed(1),
    );
  }
  return points.join(' ');
}

export function VoiceWaveform({
  track,
  readTick,
}: {
  track: Track;
  readTick: () => number | null;
}) {
  const [points, setPoints] = useState('');
  const settings = useEffectEvent(() => {
    const tick = readTick();
    const get = (param: 'pitch' | 'tone' | 'decay') =>
      tick === null ? track[param] : valueAt(track, param, tick);
    return [
      get('pitch'),
      get('tone'),
      get('decay'),
      designAt(track, tick),
    ] as const;
  });
  const instrument = track.instrument;
  useEffect(() => {
    if (typeof OfflineAudioContext === 'undefined') return;
    let active = true;
    let timer: number;
    let last = '';
    // Limit expensive renders during a drag or a recorded sweep. Only one
    // offline graph may run at a time and idle controls reuse the last trace.
    async function refresh() {
      const values = settings();
      const key = JSON.stringify(values);
      if (key !== last) {
        last = key;
        try {
          const samples = await renderVoice(instrument, ...values);
          if (active)
            setPoints(waveform(samples, instrument, values[3].attack));
        } catch {
          // A browser may disable offline rendering while live playback works.
          if (active) setPoints('');
          return;
        }
      }
      if (active) timer = window.setTimeout(refresh, 100);
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [instrument]);
  return (
    <svg
      className="waveform"
      viewBox="0 0 600 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d="M0 50H600" stroke="#365054" />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
