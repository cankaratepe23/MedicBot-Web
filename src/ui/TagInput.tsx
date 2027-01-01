import { useId, useState } from 'react';
import { toStoredName } from '../text';
import './TagInput.css';

interface Props {
  label: string;
  hint?: string;
  values: string[];
  onChange: (values: string[]) => void;
  /** Offered while typing. */
  suggestions?: string[];
  /** A tag is written as "tag:name" in searches, so it can't contain a colon itself. */
  forbidden?: RegExp;
}

/** Several short texts, for tags and aliases. Enter, a comma or leaving the field adds what was typed. */
export function TagInput({ label, hint, values, onChange, suggestions = [], forbidden }: Props) {
  const id = useId();
  const [text, setText] = useState('');

  const add = (typed: string) => {
    const added = typed.split(',').map(part => toStoredName(forbidden ? part.replace(forbidden, ' ') : part)).filter(Boolean);
    setText('');
    if (added.length > 0) onChange([...new Set([...values, ...added])]);
  };

  return (
    <div className='field'>
      <label htmlFor={id}>{label}</label>
      <div className='tag-input input'>
        {values.map(value => (
          <button key={value} type='button' className='tag-input__value' aria-label={`Remove ${value}`}
            onClick={() => onChange(values.filter(v => v !== value))}>
            {value}<span aria-hidden='true'>×</span>
          </button>
        ))}
        <input
          id={id}
          value={text}
          list={suggestions.length > 0 ? `${id}-list` : undefined}
          autoComplete='off'
          enterKeyHint='done'
          onChange={event => event.target.value.includes(',') ? add(event.target.value) : setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && text.trim()) {
              event.preventDefault();
              add(text);
            } else if (event.key === 'Backspace' && !text && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => add(text)} />
      </div>
      {hint && <span className='hint'>{hint}</span>}
      {suggestions.length > 0 && (
        <datalist id={`${id}-list`}>{suggestions.filter(s => !values.includes(s)).map(s => <option key={s} value={s} />)}</datalist>
      )}
    </div>
  );
}
