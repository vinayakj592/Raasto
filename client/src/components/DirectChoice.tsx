import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/StoreProvider.js';
import { useDirect } from '../state/DirectProvider.js';
import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { formatBytes } from '../lib/format.js';
import { Icon } from './Icon.js';

/**
 * Shown only when another device is on this raasto — which is the only time
 * the two options are meaningfully different.
 *
 * Split in two so the modal's body-scroll lock lives in a component that only
 * exists while the modal does. Hooks cannot run after an early return, so a
 * single self-gating component would lock and blur the page permanently.
 */
export function DirectChoice() {
  const { choice } = useDirect();
  if (!choice) return null;
  return <ChoiceModal files={choice} />;
}

function ChoiceModal({ files: choice }: { files: File[] }) {
  const { peers, resolveChoice } = useDirect();
  const { addFiles } = useStore();
  useLockBodyScroll();

  const total = choice.reduce((n, f) => n + f.size, 0);
  const title =
    choice.length === 1 ? choice[0]!.name : `${choice.length} files · ${formatBytes(total)}`;

  const upload = () => {
    const files = resolveChoice(null);
    if (files) addFiles(files);
  };
  // Backing out of the question must not answer it: the whole point of this
  // modal is that one road reaches the server and the other never does.
  const dismiss = () => {
    resolveChoice(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return createPortal(
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={dismiss}>
      <div className="modal choice-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title">{title}</span>
          <button className="icon-btn" onClick={dismiss} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="choice-body">
          {peers.map((p) => (
            <button key={p.id} className="choice-row direct" onClick={() => resolveChoice(p.id)}>
              <span className="choice-ico">⚡</span>
              <span className="choice-text">
                <b>Send to {p.label}</b>
                <em>Straight between the devices · never reaches the server</em>
              </span>
            </button>
          ))}

          <button className="choice-row" onClick={upload}>
            <span className="choice-ico">
              <Icon name="upload" size={17} />
            </span>
            <span className="choice-text">
              <b>Add to the raasto</b>
              <em>Every device sees it, on the road, until it clears</em>
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
