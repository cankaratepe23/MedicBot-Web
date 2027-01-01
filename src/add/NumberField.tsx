import { useState } from 'react';

interface Props {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** A number that can be typed. What is typed counts when it is complete: on Enter or when the field is left. */
export function NumberField({ label, unit, value, min, max, onChange }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const finish = () => {
    setTyped(null);
    if (typed === null) return;
    // People with a Turkish keyboard type a comma.
    const number = Number(typed.replace(',', '.').replace('−', '-'));
    if (typed.trim() && Number.isFinite(number)) onChange(Math.max(min, Math.min(max, number)));
  };
  return (
    <span className='number'>
      <input
        className='input' inputMode={min < 0 ? 'text' : 'decimal'} autoComplete='off' aria-label={`${label}, ${unit}`}
        value={typed ?? String(value)}
        onFocus={event => event.target.select()}
        onChange={event => setTyped(event.target.value)}
        onBlur={finish}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); finish(); }
          if (event.key === 'Escape') setTyped(null);
        }} />
      <span aria-hidden='true'>{unit}</span>
    </span>
  );
}
