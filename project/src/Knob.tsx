import { useRef, useState } from 'react';
import type { Parameter } from './store/sequencerStore';
import { useKnobDrag } from './useKnobDrag';

type KnobProps = {
  label: string;
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  param: Parameter;
  defaultValue: number;
  onChange: (value: number) => void;
};

const sweep = 280;

function readout(param: Parameter, value: number) {
  if (param === 'attack' || param === 'sweepTime') {
    return { display: value + ' ms', valueText: value + ' milliseconds' };
  }
  if (param === 'cutoff') {
    return { display: value + ' Hz', valueText: value + ' hertz' };
  }
  if (
    param === 'tone' ||
    param === 'decay' ||
    param === 'drive' ||
    param === 'resonance'
  ) {
    return { display: value + '%', valueText: value + '%' };
  }
  if (param === 'pitch' || param === 'sweep') {
    const signed = value > 0 ? '+' + value : String(value);
    return {
      display: signed + ' st',
      valueText: signed + (Math.abs(value) === 1 ? ' semitone' : ' semitones'),
    };
  }
  if (param === 'pan') {
    if (value === 0) return { display: 'C', valueText: 'Center' };
    const percent = Math.round(Math.abs(value) * 1000) / 10;
    const direction = value < 0 ? 'Left' : 'Right';
    return {
      display: direction[0] + percent,
      valueText: direction + ' ' + percent + '%',
    };
  }
  return { display: value + ' dB', valueText: value + ' dB' };
}

export function Knob({
  label,
  name,
  min,
  max,
  step,
  value,
  param,
  defaultValue,
  onChange,
}: KnobProps) {
  const [draft, setDraft] = useState<string>();
  const edited = useRef(false);
  const pitch = param === 'pitch';
  const scale = param === 'pan' ? 100 : 1;
  const numeric = String(Number((value * scale).toFixed(pitch ? 2 : 1)));
  const { display, valueText } = readout(param, value);
  // Equal travel per octave makes low cutoff frequencies easy to dial in.
  const log = param === 'cutoff';
  const drag = useKnobDrag(
    value,
    min,
    max,
    step,
    onChange,
    pitch ? 'pitch' : log ? 'log' : 'linear',
  );
  const angleFor = (v: number) =>
    ((log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)) -
      0.5) *
    sweep;
  const angle = angleFor(value);
  // Bipolar knobs grow from neutral, the others from the left stop.
  const origin = angleFor(min < 0 && max > 0 ? 0 : min);
  const length = Math.abs(angle - origin);

  return (
    <div className="knob">
      <span>{label}</span>
      <span className="knob-face">
        <svg viewBox="-36 -36 72 72" aria-hidden="true" fill="none">
          <g strokeLinecap="round" strokeWidth="4">
            <circle
              r="27"
              stroke="#424c50"
              pathLength="360"
              strokeDasharray={sweep + ' 360'}
              transform="rotate(130)"
            />
            {length > 0 && (
              <circle
                r="27"
                stroke="currentColor"
                pathLength="360"
                strokeDasharray={length + ' 360'}
                transform={'rotate(' + (Math.min(angle, origin) - 90) + ')'}
              />
            )}
          </g>
          {[-140, -105, -70, -35, 0, 35, 70, 105, 140].map((tick) => (
            <path
              key={tick}
              d="M0 -32V-35"
              stroke={tick === 0 ? '#fff' : '#829097'}
              transform={'rotate(' + tick + ')'}
            />
          ))}
          <circle r="21" fill="#22292d" stroke="#525d62" />
          <path
            data-pointer=""
            d="M0 -7V-20"
            stroke="#fff"
            strokeWidth="3"
            strokeLinecap="round"
            transform={'rotate(' + angle + ')'}
          />
        </svg>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={name}
          aria-valuetext={valueText}
          aria-orientation="vertical"
          title={
            pitch
              ? 'Drag or use arrows for semitones. Hold Shift for cents. Double-click to reset.'
              : 'Drag up or down. Hold Shift for fine control. Double-click to reset.'
          }
          {...drag}
          onKeyDown={(event) => {
            if (!pitch) return;
            const key = event.key;
            const up = key === 'ArrowUp' || key === 'ArrowRight';
            if (!up && key !== 'ArrowDown' && key !== 'ArrowLeft') return;
            event.preventDefault();
            const delta = (up ? 1 : -1) * (event.shiftKey ? step : 1);
            const next = Math.max(
              min,
              Math.min(max, Number((value + delta).toFixed(2))),
            );
            if (next !== value) onChange(next);
          }}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
          onDoubleClick={() => onChange(defaultValue)}
        />
      </span>
      <input
        className="knob-value"
        type="text"
        aria-label={name + ' value'}
        title={
          param === 'pan'
            ? 'Enter −100 (left) to 100 (right)'
            : pitch
              ? 'Enter semitones from ' +
                min +
                ' to +' +
                max +
                ' to two decimal places'
              : 'Enter ' + label.toLowerCase() + ' from ' + min + ' to ' + max
        }
        value={draft ?? display}
        onMouseDown={(event) => {
          if (event.currentTarget !== document.activeElement) {
            event.preventDefault();
            event.currentTarget.focus();
          }
        }}
        onFocus={(event) => {
          event.currentTarget.value = numeric;
          setDraft(numeric);
          event.currentTarget.select();
        }}
        onChange={(event) => {
          edited.current = true;
          setDraft(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            event.preventDefault();
            edited.current = false;
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          setDraft(undefined);
          if (!edited.current) return;
          edited.current = false;
          const text = event.currentTarget.value.trim().replace('−', '-');
          const pattern = pitch
            ? /^[+-]?(?:\d+|\d*\.\d{1,2})$/
            : /^[+-]?(?:\d+|\d*\.\d)$/;
          if (!pattern.test(text)) return;
          const next = Number((Number(text) / scale).toFixed(3));
          if (
            (step !== 1 || Number.isInteger(next)) &&
            next >= min &&
            next <= max &&
            next !== value
          )
            onChange(next);
        }}
      />
    </div>
  );
}
