import { useState } from 'react';
import { useStore } from '../state/StoreProvider.js';
import { api, ApiError } from '../lib/api.js';
import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { Icon } from './Icon.js';
import { PinInput } from './PinInput.js';
import { useToast } from './Toaster.js';

function shakeOnce(set: (v: boolean) => void): void {
  set(true);
  setTimeout(() => set(false), 500);
}

/** Two-step claim: choose a PIN, confirm it, own the address. */
export function ClaimModal({ onClose }: { onClose: () => void }) {
  const { name, refetch } = useStore();
  const { toast } = useToast();
  const [first, setFirst] = useState('');
  const [confirm, setConfirm] = useState('');
  const [step, setStep] = useState<'set' | 'confirm'>('set');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  useLockBodyScroll();

  const finish = async (value: string) => {
    if (value !== first) {
      setConfirm('');
      shakeOnce(setShake);
      return;
    }
    setBusy(true);
    try {
      await api.claim(name, value);
      await refetch();
      toast('success', `${window.location.host}/${name} is yours — this device stays unlocked.`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_CLAIMED') {
        toast('error', 'Someone claimed this raasto just now.');
        await refetch();
        onClose();
      } else {
        toast('error', 'Could not claim — try again.');
        setBusy(false);
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal claim-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">Claim {window.location.host}/{name}</span>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-content claim-body">
          {step === 'set' ? (
            <>
              <p className="claim-lead">Choose a six-digit PIN for this address.</p>
              <PinInput
                value={first}
                onChange={setFirst}
                onComplete={() => setStep('confirm')}
                autoFocus
                label="Choose a six-digit PIN"
              />
            </>
          ) : (
            <>
              <p className="claim-lead">Type it once more to confirm.</p>
              <PinInput
                value={confirm}
                onChange={setConfirm}
                onComplete={(v) => void finish(v)}
                autoFocus
                disabled={busy}
                shake={shake}
                label="Confirm the PIN"
              />
              <button
                className="claim-back"
                onClick={() => {
                  setStep('set');
                  setFirst('');
                  setConfirm('');
                }}
              >
                ← PICK A DIFFERENT PIN
              </button>
            </>
          )}
          <p className="claim-note">
            Only people with the PIN can open this raasto. There&rsquo;s no recovery — if the PIN is
            lost, the road simply clears after 3 quiet days.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Change the PIN: current, then new, then confirm. */
export function ChangePinModal({ onClose }: { onClose: () => void }) {
  const { name } = useStore();
  const { toast } = useToast();
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>('current');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  useLockBodyScroll();

  const finish = async (value: string) => {
    if (value !== next) {
      setConfirm('');
      shakeOnce(setShake);
      return;
    }
    setBusy(true);
    try {
      await api.changePin(name, current, value);
      toast('success', 'PIN changed — other devices will need the new one.');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PIN_INVALID') {
        toast('error', 'The current PIN was not right.');
        setStep('current');
        setCurrent('');
        setNext('');
        setConfirm('');
        setBusy(false);
      } else {
        toast('error', 'Could not change the PIN — try again.');
        setBusy(false);
      }
    }
  };

  const steps = {
    current: { lead: 'Enter the current PIN.', value: current, set: setCurrent },
    new: { lead: 'Choose the new six-digit PIN.', value: next, set: setNext },
    confirm: { lead: 'Type the new PIN once more.', value: confirm, set: setConfirm },
  }[step];

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal claim-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">Change PIN</span>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-content claim-body">
          <p className="claim-lead">{steps.lead}</p>
          <PinInput
            key={step}
            value={steps.value}
            onChange={steps.set}
            onComplete={(v) => {
              if (step === 'current') setStep('new');
              else if (step === 'new') setStep('confirm');
              else void finish(v);
            }}
            autoFocus
            disabled={busy}
            shake={shake}
            label={steps.lead}
          />
        </div>
      </div>
    </div>
  );
}

/** Release the address: PIN required; items stay, the lock goes. */
export function ReleaseModal({ onClose }: { onClose: () => void }) {
  const { name, refetch } = useStore();
  const { toast } = useToast();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  useLockBodyScroll();

  const submit = async (value: string) => {
    setBusy(true);
    try {
      await api.release(name, value);
      await refetch();
      toast('success', 'Released — this raasto is open again.');
      onClose();
    } catch (err) {
      setPin('');
      setBusy(false);
      if (err instanceof ApiError && err.code === 'PIN_INVALID') {
        shakeOnce(setShake);
      } else {
        toast('error', 'Could not release — try again.');
      }
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal claim-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">Release {window.location.host}/{name}</span>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-content claim-body">
          <p className="claim-lead">
            Enter the PIN to remove the lock. Items stay; anyone with the link can open it again.
          </p>
          <PinInput
            value={pin}
            onChange={setPin}
            onComplete={(v) => void submit(v)}
            autoFocus
            disabled={busy}
            shake={shake}
            label="Current PIN"
          />
        </div>
      </div>
    </div>
  );
}
