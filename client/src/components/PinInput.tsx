import { useRef, useState } from 'react';
import { PIN_LENGTH } from '@raasto/shared';

/**
 * Six PIN boxes backed by one invisible input, so focus, paste, and the
 * mobile numeric keyboard all just work.
 */
export function PinInput({
  value,
  onChange,
  onComplete,
  autoFocus = false,
  disabled = false,
  shake = false,
  label,
}: {
  value: string;
  onChange: (pin: string) => void;
  onComplete?: (pin: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
  shake?: boolean;
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  const set = (raw: string) => {
    const pin = raw.replace(/\D/g, '').slice(0, PIN_LENGTH);
    onChange(pin);
    if (pin.length === PIN_LENGTH) onComplete?.(pin);
  };

  return (
    <div
      className={`pin${shake ? ' shake' : ''}${disabled ? ' disabled' : ''}`}
      onClick={() => input.current?.focus()}
    >
      <input
        ref={input}
        className="pin-real"
        value={value}
        onChange={(e) => set(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        disabled={disabled}
        aria-label={label}
      />
      {Array.from({ length: PIN_LENGTH }, (_, i) => (
        <span
          key={i}
          className={`pin-box${focused && i === Math.min(value.length, PIN_LENGTH - 1) ? ' at' : ''}${value[i] ? ' full' : ''}`}
          aria-hidden="true"
        >
          {value[i] ? '•' : ''}
        </span>
      ))}
    </div>
  );
}
