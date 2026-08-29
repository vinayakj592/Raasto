import { useCallback, useEffect, useState } from 'react';
import type { Item } from '@raasto/shared';
import { useStore } from '../state/StoreProvider.js';
import { useDirect } from '../state/DirectProvider.js';
import { DirectChoice } from '../components/DirectChoice.js';
import { TransferDock } from '../components/TransferDock.js';
import { ComposerBar } from '../components/ComposerBar.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { DropZoneOverlay } from '../components/DropZoneOverlay.js';
import { EditTextModal } from '../components/EditTextModal.js';
import { EmptyState } from '../components/EmptyState.js';
import { ExpiredState } from '../components/ExpiredState.js';
import { Header } from '../components/Header.js';
import { LockScreen } from '../components/LockScreen.js';
import { PreviewModal } from '../components/PreviewModal.js';
import { useToast } from '../components/Toaster.js';
import { classifyPaste, isEditableTarget } from '../lib/clipboard.js';
import { MonadTheme } from '../components/themes/MonadTheme.js';

export function MainPage() {
  const { state, uploads, addFiles, addText, deleteItem, clearAll } = useStore();
  const { offer } = useDirect();
  const { toast } = useToast();

  // With a peer present, files are a question rather than an upload. Every
  // way a file can arrive — drop, picker, paste — goes through here.
  const takeFiles = useCallback(
    (files: File[]) => {
      if (!offer(files)) addFiles(files);
    },
    [offer, addFiles],
  );
  const [previewItem, setPreviewItem] = useState<Item | null>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: 'delete-item'; item: Item }
    | { kind: 'clear-all' }
    | null
  >(null);

  useEffect(() => {
    document.title = `${window.location.pathname.slice(1)} · Raasto`;
    return () => {
      document.title = 'Raasto';
    };
  }, []);

  useEffect(() => {
    if (state.raasto?.locked) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const result = classifyPaste(e.clipboardData);
      if (result.kind === 'empty') return;
      e.preventDefault();
      if (result.kind === 'files') {
        takeFiles(result.files);
      } else {
        void addText(result.content).then((ok) => {
          if (ok) toast('success', result.kind === 'link' ? 'Link added.' : 'Text added.');
        });
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [takeFiles, addText, toast, state.raasto?.locked]);

  const requestDelete = useCallback((item: Item) => setConfirm({ kind: 'delete-item', item }), []);
  const requestClear = useCallback(() => setConfirm({ kind: 'clear-all' }), []);

  if (state.status === 'expired') {
    return <ExpiredState />;
  }

  if (state.status === 'error') {
    return (
      <div className="page-center">
        <p className="muted">
          {state.errorCode === 'NETWORK'
            ? "Can't reach the raasto — check your connection."
            : 'This raasto could not be loaded.'}
        </p>
        <button className="btn" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }

  const isEmpty =
    state.status === 'ready' && state.items.length === 0 && uploads.length === 0;
  const locked = state.raasto?.locked === true;

  return (
    <div className="raasto-page">
      <Header onClearAll={requestClear} />
      {!locked && <DropZoneOverlay onFiles={takeFiles} />}

      <main className="raasto-main">
        {state.status === 'loading' ? (
          <div className="page-center">
            <div className="spinner" aria-label="Loading" />
          </div>
        ) : locked ? (
          <LockScreen />
        ) : isEmpty ? (
          <EmptyState />
        ) : (
          <MonadTheme onPreview={setPreviewItem} onEdit={setEditingItem} onDelete={requestDelete} />
        )}
      </main>

      {!locked && <TransferDock />}
      {!locked && <ComposerBar />}
      {!locked && <DirectChoice />}

      {previewItem && (
        <PreviewModal
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onNavigate={setPreviewItem}
        />
      )}
      {editingItem && (
        <EditTextModal item={editingItem} onClose={() => setEditingItem(null)} />
      )}
      {confirm?.kind === 'delete-item' && (
        <ConfirmDialog
          title="Delete this item?"
          body={confirm.item.name ?? confirm.item.content?.slice(0, 80) ?? 'This item'}
          confirmLabel="Delete"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            void deleteItem(confirm.item);
            setConfirm(null);
            setPreviewItem((p) => (p?.id === confirm.item.id ? null : p));
          }}
        />
      )}
      {confirm?.kind === 'clear-all' && (
        <ConfirmDialog
          title="Clear the whole raasto?"
          body="Every item on this raasto is deleted for everyone. This can't be undone."
          confirmLabel="Clear all"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            void clearAll();
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}
