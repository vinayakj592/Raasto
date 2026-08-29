import { useDirect } from '../state/DirectProvider.js';
import { formatBytes } from '../lib/format.js';
import { Icon } from './Icon.js';
import type { Transfer } from '../lib/rtc.js';

function rateLabel(t: Transfer): string {
  if (t.status === 'done') return 'Delivered';
  if (t.status === 'cancelled') return t.error ?? 'Stopped';
  if (t.status === 'error') return t.error ?? 'Failed';
  if (t.status === 'connecting') return 'Finding the device…';
  // the Accept/Decline buttons already say what this is; the size is the
  // fact the person actually needs to decide
  if (t.status === 'awaiting') {
    return t.direction === 'send' ? 'Waiting to be accepted…' : formatBytes(t.size);
  }
  if (t.rate <= 0) return formatBytes(t.moved);
  const left = t.size > t.moved ? (t.size - t.moved) / t.rate : 0;
  const eta = left > 1 ? ` · ${left < 60 ? `${Math.ceil(left)}s` : `${Math.ceil(left / 60)}m`} left` : '';
  return `${formatBytes(t.rate)}/s${eta}`;
}

/**
 * Live direct transfers, docked above the composer. Deliberately not a modal:
 * a transfer is something you glance at, not something you stop to answer —
 * except the one case that genuinely needs an answer, which grows buttons.
 */
export function TransferDock() {
  const { transfers, accept, decline, cancel, dismiss, fallbackToUpload } = useDirect();
  if (transfers.length === 0) return null;

  return (
    <div className="tdock" aria-live="polite">
      {transfers.map((t) => {
        const pct = t.size > 0 ? Math.min(100, (t.moved / t.size) * 100) : 0;
        const incoming = t.direction === 'receive' && t.status === 'awaiting';
        // a direct route that never opened is the one failure with an obvious
        // second option, so offer it rather than making them find the file again
        const recoverable = t.direction === 'send' && t.status === 'error';
        const running = t.status === 'transferring' || t.status === 'connecting';
        return (
          <div key={t.id} className={`tcard ${t.status}`}>
            <span className="tcard-ico">
              {t.status === 'done' ? (
                <Icon name="check" size={15} />
              ) : t.direction === 'send' ? (
                <Icon name="upload" size={15} />
              ) : (
                <Icon name="download" size={15} />
              )}
            </span>

            <span className="tcard-text">
              <b>{t.name}</b>
              <em>
                {t.direction === 'send' ? `to ${t.peerLabel}` : `from ${t.peerLabel}`} ·{' '}
                {rateLabel(t)}
              </em>
            </span>

            {recoverable ? (
              <span className="tcard-acts">
                <button className="tbtn ghost" onClick={() => dismiss(t.id)}>
                  Dismiss
                </button>
                <button className="tbtn solid" onClick={() => fallbackToUpload(t.id)}>
                  Use the raasto
                </button>
              </span>
            ) : incoming ? (
              <span className="tcard-acts">
                <button className="tbtn ghost" onClick={() => decline(t.id)}>
                  Decline
                </button>
                <button className="tbtn solid" onClick={() => accept(t.id)}>
                  Accept
                </button>
              </span>
            ) : running || t.status === 'awaiting' ? (
              <button className="icon-btn" onClick={() => cancel(t.id)} aria-label="Stop transfer">
                <Icon name="x" size={15} />
              </button>
            ) : t.status === 'error' ? (
              <button className="icon-btn" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                <Icon name="x" size={15} />
              </button>
            ) : null}

            {t.size > 0 && (t.status === 'transferring' || t.status === 'done') && (
              <i className="tcard-bar" style={{ width: `${pct}%` }} aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}
