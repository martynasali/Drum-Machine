import { useRef, useState } from 'react';
import { useKnobDrag } from './useKnobDrag';

type KnobProps = {
  label: string;
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  valueText?: string;
  defaultValue: number;
  bipolar?: boolean;
  onChange: (value: number) => void;
};

const sweep = 280;

export function Knob({
  label,
  name,
  min,
  max,
  step,
  value,
  display,
  valueText,
  defaultValue,
  bipolar,
  onChange,
}: KnobProps) {
  const [draft, setDraft] = useState<string>();
  const edited = useRef(false);
  const scale = bipolar ? 100 : 1;
  const numeric = String(Math.round(value * scale));
  const drag = useKnobDrag(value, min, max, step, onChange);
  const angle = ((value - min) / (max - min) - 0.5) * sweep;
  // Volume fills from the left stop. Pan grows outward from twelve o'clock.
  const origin = bipolar ? 0 : -sweep / 2;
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
          aria-valuetext={valueText ?? display}
          aria-orientation="vertical"
          title="Drag up or down. Hold Shift for fine control. Double-click to reset."
          {...drag}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
          onDoubleClick={() => onChange(defaultValue)}
        />
      </span>
      <input
        className="knob-value"
        type="text"
        aria-label={name + ' value'}
        title={
          bipolar
            ? 'Enter −100 (left) to 100 (right)'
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
            edited.current = false;
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          setDraft(undefined);
          if (!edited.current) return;
          edited.current = false;
          const text = event.currentTarget.value.trim().replace('−', '-');
          const next = Number(text) / scale;
          if (
            /^[+-]?\d+$/.test(text) &&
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
