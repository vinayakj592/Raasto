import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { Icon } from './Icon.js';

export interface SheetAction {
  icon: string;
  label: string;
  danger?: boolean;
  onClick: () => void;
}

/** The mobile-native overflow menu: a bottom sheet with big rows. */
export function ActionSheet({
  title,
  actions,
  onClose,
}: {
  title?: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  useLockBodyScroll();
  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-card">
          {title && <p className="sheet-title">{title}</p>}
          {actions.map((a) => (
            <button
              key={a.label}
              className={a.danger ? 'danger' : ''}
              onClick={() => {
                onClose();
                a.onClick();
              }}
            >
              <Icon name={a.icon} size={18} />
              {a.label}
            </button>
          ))}
        </div>
        <div className="sheet-card">
          <button className="sheet-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
