import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { validateRaastoName } from '@raasto/shared';
import { randomRaastoName } from '../lib/random-name.js';

export function NameForm({
  autoFocus = false,
  initialValue = '',
  initialTouched = false,
  cta = 'OPEN RAASTO →',
}: {
  autoFocus?: boolean;
  initialValue?: string;
  initialTouched?: boolean;
  cta?: string;
}) {
  const navigate = useNavigate();
  const [value, setValue] = useState(initialValue);
  const [touched, setTouched] = useState(initialTouched);

  const validation = useMemo(() => validateRaastoName(value), [value]);
  const showError = touched && value.trim().length > 0 && !validation.ok;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (validation.ok) navigate(`/${validation.name}`);
  };

  return (
    <form className="bnf" onSubmit={submit}>
      <div className="bnf-row">
        <label className={`bnf-pill${showError ? ' has-error' : ''}`}>
          <span className="bnf-prefix" aria-hidden="true">
            {window.location.host}/
          </span>
          <input
            type="text"
            value={value}
            placeholder="any-name"
            autoFocus={autoFocus}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={64}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-label="Raasto name"
          />
          <button
            type="button"
            className="bnf-rnd"
            title="Random hard-to-guess name"
            onClick={() => {
              setValue(randomRaastoName());
              setTouched(false);
            }}
          >
            RND
          </button>
        </label>
        <button type="submit" className="bnf-go" disabled={!validation.ok}>
          {cta}
        </button>
      </div>
      {showError && !validation.ok && <p className="bnf-error">× {validation.reason}</p>}
    </form>
  );
}
