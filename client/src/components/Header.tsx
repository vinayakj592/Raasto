import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/StoreProvider.js';
import { api } from '../lib/api.js';
import { copyText } from '../lib/clipboard.js';
import { formatDuration } from '../lib/format.js';
import { ChangePinModal, ClaimModal, ReleaseModal } from './ClaimModals.js';
import { Icon } from './Icon.js';
import { QrModal } from './QrModal.js';
import { useToast } from './Toaster.js';

export function Header({ onClearAll }: { onClearAll: () => void }) {
  const { name, state, refetch } = useStore();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const [claimDialog, setClaimDialog] = useState<'claim' | 'pin' | 'release' | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrap = useRef<HTMLSpanElement>(null);

  // any click outside the menu, or Escape, dismisses it
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuWrap.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const claimed = state.raasto?.claimed === true;
  const locked = state.raasto?.locked === true;

  const lockNow = async () => {
    setMenuOpen(false);
    try {
      await api.lock(name);
      await refetch();
    } catch {
      toast('error', 'Could not lock — try again.');
    }
  };

  const connection = state.connection;
  const retention = state.limits ? formatDuration(state.limits.retentionHours) : null;
  const hoursLeft =
    state.raasto?.exists && state.raasto.expiresAt
      ? Math.max(1, Math.round((state.raasto.expiresAt - Date.now()) / 3.6e6))
      : null;

  // a locked raasto shows neither a claim chip nor an expiry — without this
  // the segmented cluster still rendered, as an empty 10px sliver
  const showClaim = state.status === 'ready' && !claimed && !locked;
  const showOwned = claimed && !locked;
  const showClears = hoursLeft !== null || retention !== null;
  const showMeta = showClaim || showOwned || showClears;

  const copyLink = async () => {
    try {
      await copyText(window.location.href);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      toast('error', 'Could not copy the link.');
    }
  };

  return (
    <header className="header">
      <div className="hdr">
        <a className="hdr-brand" href="/" aria-label="Raasto home">
          <svg width="21" height="21" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path
              d="M6 26 C 6 12, 26 20, 26 6"
              stroke="#2b59d1"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray="0.1 6.4"
            />
            <circle cx="6" cy="26" r="3.4" fill="#242424" />
            <circle cx="26" cy="6" r="3.4" fill="#2b59d1" />
          </svg>
          <span className="hdr-word">raasto</span>
        </a>
        {/* a locked raasto has no stream to be live on — an amber
            "reconnecting" dot would just be wrong */}
        <span
          className={`conn-dot conn-${locked ? 'idle' : connection}`}
          title={
            locked
              ? 'Locked — unlock to sync'
              : connection === 'live'
                ? 'Live — changes sync instantly'
                : connection === 'offline'
                  ? 'Reconnecting…'
                  : 'Connecting…'
          }
        />

        <span className="hdr-spacer" aria-hidden="true" />

        {showMeta && (
          <span className="hdr-meta">
            {showClaim && (
              <button
                className="hdr-seg act"
                onClick={() => setClaimDialog('claim')}
                title="Set a PIN so only you can open this raasto"
              >
                <Icon name="unlock" size={13} />
                <span>CLAIM</span>
              </button>
            )}
            {showOwned && (
              <span className="hdr-lockwrap" ref={menuWrap}>
                <button
                  className="hdr-seg act owned"
                  onClick={() => setMenuOpen((v) => !v)}
                  title="This raasto is yours"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  <Icon name="lock" size={13} />
                  <span>YOURS</span>
                  <b className="hdr-caret" aria-hidden="true">
                    ▾
                  </b>
                </button>
                {menuOpen && (
                  <span className="hdr-menu" role="menu">
                    <button role="menuitem" onClick={() => void lockNow()}>
                      <Icon name="lock" size={14} /> Lock now
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setClaimDialog('pin');
                      }}
                    >
                      <Icon name="edit" size={14} /> Change PIN…
                    </button>
                    <button
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setClaimDialog('release');
                      }}
                    >
                      <Icon name="unlock" size={14} /> Release address…
                    </button>
                  </span>
                )}
              </span>
            )}
            {(showClaim || showOwned) && showClears && <i className="hdr-sep" aria-hidden="true" />}
            {showClears && (
              <span
                className="hdr-seg info"
                title={`Anyone with this link can view this raasto. It clears after ${retention ?? '3 days'} of inactivity.`}
              >
                {hoursLeft !== null ? `CLEARS IN ${hoursLeft}H` : `CLEARS AFTER ${retention}`}
              </span>
            )}
          </span>
        )}
        <span className={`hdr-share${copied ? ' done' : ''}`}>
          <button className="hdr-share-copy" onClick={() => void copyLink()}>
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            <span>{copied ? 'COPIED' : 'COPY LINK'}</span>
          </button>
          <i className="hdr-share-sep" aria-hidden="true" />
          <button
            className="hdr-share-qr"
            onClick={() => setQrOpen(true)}
            title="Scan on your phone"
            aria-label="Show QR code for this link"
          >
            <Icon name="qr" size={16} />
          </button>
        </span>
        {state.items.length > 0 && (
          <button
            className="icon-btn hdr-trash"
            onClick={onClearAll}
            title="Clear all items"
            aria-label="Clear all items"
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
      {claimDialog === 'claim' &&
        createPortal(<ClaimModal onClose={() => setClaimDialog(null)} />, document.body)}
      {claimDialog === 'pin' &&
        createPortal(<ChangePinModal onClose={() => setClaimDialog(null)} />, document.body)}
      {claimDialog === 'release' &&
        createPortal(<ReleaseModal onClose={() => setClaimDialog(null)} />, document.body)}
      {qrOpen && createPortal(<QrModal name={name} onClose={() => setQrOpen(false)} />, document.body)}
    </header>
  );
}
