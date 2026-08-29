import { useEffect, useRef, useState } from 'react';
import type { Item } from '@raasto/shared';
import { useStore } from '../state/StoreProvider.js';
import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { isCodeShaped } from '../lib/use-code-lang.js';
import { CodeArea } from './CodeArea.js';
import { Icon } from './Icon.js';

export function EditTextModal({ item, onClose }: { item: Item; onClose: () => void }) {
  const { editItem, state } = useStore();
  useLockBodyScroll();
  const [value, setValue] = useState(item.content ?? '');
  const [busy, setBusy] = useState(false);
  // decided once per open, so the editor doesn't flip mid-typing
  const [asCode] = useState(() => item.type === 'text' && isCodeShaped(item.content ?? ''));
  const textarea = useRef<HTMLTextAreaElement>(null);
  const maxLength = state.limits?.maxTextLength;

  useEffect(() => {
    textarea.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    if (busy || !value.trim()) return;
    setBusy(true);
    const ok = await editItem(item.id, value);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal edit-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">Edit {item.type}</span>
          <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close editor">
            <Icon name="x" />
          </button>
        </header>
        <div className="modal-content">
          {asCode ? (
            <CodeArea
              value={value}
              onChange={setValue}
              maxLength={maxLength}
              ariaLabel="Item content"
              autoFocus
            />
          ) : (
            <textarea
              ref={textarea}
              className="edit-textarea"
              value={value}
              maxLength={maxLength}
              onChange={(e) => setValue(e.target.value)}
              aria-label="Item content"
            />
          )}
        </div>
        <footer className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !value.trim()}>
            Save
          </button>
        </footer>
      </div>
    </div>
  );
}
