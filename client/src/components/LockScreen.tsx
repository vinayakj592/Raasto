import { useState } from 'react';
import { useStore } from '../state/StoreProvider.js';
import { api, ApiError } from '../lib/api.js';
import { PinInput } from './PinInput.js';
import { useToast } from './Toaster.js';

/** The road behind a PIN — the origin pill ends at a lock. */
export function LockScreen() {
  const { name, state, refetch } = useStore();
  const { toast } = useToast();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const submit = async (value: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.unlock(name, value);
      await refetch();
    } catch (err) {
      setPin('');
      if (err instanceof ApiError && err.code === 'NOT_CLAIMED') {
        // released from another device while we sat at the lock screen
        await refetch();
      } else if (err instanceof ApiError && err.code === 'PIN_INVALID') {
        setShake(true);
        setTimeout(() => setShake(false), 500);
      } else {
        toast('error', 'Could not unlock — check your connection.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="er lk">
      <div className="rt-origin er-in">
        <svg width="17" height="17" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path
            d="M6 26 C 6 12, 26 20, 26 6"
            stroke="#2b59d1"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeDasharray="0.1 6.4"
          />
          <circle cx="6" cy="26" r="3.4" fill="#242424" />
          <circle cx="26" cy="6" r="3.4" fill="#2b59d1" />
        </svg>
        {/* one flex item, or the row gap opens a hole inside the URL */}
        <span className="rt-url">
          {window.location.host}/<b>{name}</b>
        </span>
      </div>

      <span className="er-spine er-in" style={{ animationDelay: '0.1s' }} aria-hidden="true" />

      <span className="lk-node er-in" style={{ animationDelay: '0.18s' }} aria-hidden="true">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
          <path
            d="M6 11V8a6 6 0 0 1 12 0v3M5 11h14v9H5v-9Zm7 3v3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      <h2 className="er-title er-in" style={{ animationDelay: '0.26s' }}>
        This raasta is <em>locked.</em>
      </h2>
      <p className="er-sub er-in" style={{ animationDelay: '0.34s' }}>
        Enter the six-digit PIN to open it. You&rsquo;ll stay unlocked on this device.
      </p>

      <div className="er-in" style={{ animationDelay: '0.42s' }}>
        <PinInput
          value={pin}
          onChange={setPin}
          onComplete={(v) => void submit(v)}
          autoFocus
          disabled={busy || state.status === 'loading'}
          shake={shake}
          label="Six-digit PIN"
        />
      </div>
    </div>
  );
}
