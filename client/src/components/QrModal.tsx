import { useEffect } from 'react';
import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { Icon } from './Icon.js';
import { QrCode } from './QrCode.js';

/** Big scannable QR for handing the raasto to another device. */
export function QrModal({ name, onClose }: { name: string; onClose: () => void }) {
  useLockBodyScroll();
  const url = `${window.location.origin}/${name}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal qr-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">Scan to open</span>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-content qr-body">
          <QrCode text={url} className="qr-big" />
          <p className="qr-url">
            {window.location.host}/<b>{name}</b>
          </p>
          <p className="qr-hint">Point your phone camera at it — the raasto opens there.</p>
        </div>
      </div>
    </div>
  );
}
