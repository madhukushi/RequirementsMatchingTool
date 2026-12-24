import { useState } from 'react';
import { Field } from '../../components/Field';

interface CommitFieldProps {
  id: string;
  label: string;
  value: string;
  /** Called when the person leaves the box or presses Enter, and only if the text changed. */
  onCommit: (value: string) => void;
  /** A message when the text is not allowed. The change is not sent. */
  validate?: (value: string) => string | undefined;
  placeholder?: string;
  disabled?: boolean;
}

/** A text box that keeps what is typed to itself and saves once, so each key press is not a save. */
export function CommitField({
  id,
  label,
  value,
  onCommit,
  validate,
  placeholder,
  disabled,
}: CommitFieldProps) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | undefined>();

  function commit() {
    const next = text.trim();
    const problem = validate?.(next);
    setError(problem);
    if (problem) return;
    if (next !== value) onCommit(next);
    setText(next);
  }

  return (
    <Field
      id={id}
      label={label}
      value={text}
      placeholder={placeholder}
      error={error}
      disabled={disabled}
      autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}
