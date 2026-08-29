import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/StoreProvider.js';
import { copyText } from '../lib/clipboard.js';
import { Icon } from './Icon.js';
import { QrCode } from './QrCode.js';
import { useToast } from './Toaster.js';

/** The road before the first drop — the origin, waiting. */
export function EmptyState() {
  const { name } = useStore();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="er">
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

      <span className="er-spine er-in" style={{ animationDelay: '0.12s' }} aria-hidden="true" />

      <div className="er-ghost er-in" style={{ animationDelay: '0.22s' }} aria-hidden="true">
        YOUR FIRST DROP LANDS HERE
      </div>

      <h2 className="er-title er-in" style={{ animationDelay: '0.32s' }}>
        The road starts <em>with a drop.</em>
      </h2>
      <p className="er-sub er-in" style={{ animationDelay: '0.42s' }}>
        Drag a file anywhere, paste with Ctrl+V, or type below — then open this link on your other
        device. It&rsquo;s already there.
      </p>

      <button
        className={`er-cta er-in${copied ? ' done' : ''}`}
        style={{ animationDelay: '0.52s' }}
        onClick={() =>
          void copyText(window.location.href)
            .then(() => {
              setCopied(true);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => setCopied(false), 1600);
            })
            .catch(() => toast('error', 'Could not copy the link.'))
        }
      >
        <Icon name={copied ? 'check' : 'copy'} size={15} />
        {copied ? 'COPIED — NOW OPEN IT THERE' : 'COPY THE LINK'}
      </button>

      <div className="er-qr er-in" style={{ animationDelay: '0.62s' }}>
        <QrCode text={`${window.location.origin}/${name}`} />
        <span>OR SCAN FROM YOUR PHONE</span>
      </div>
    </div>
  );
}
