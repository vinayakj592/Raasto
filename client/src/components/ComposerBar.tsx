import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useStore } from '../state/StoreProvider.js';
import { useDirect } from '../state/DirectProvider.js';
import { readClipboard } from '../lib/clipboard.js';
import { useTouch } from '../lib/useTouch.js';
import { Icon } from './Icon.js';
import { useToast } from './Toaster.js';

const canUseClipboardRead =
  typeof navigator !== 'undefined' && Boolean(navigator.clipboard);

export function ComposerBar() {
  const { addFiles, addText, state } = useStore();
  const { offer } = useDirect();
  // same fork as a drop: ask when there is another device to ask about
  const takeFiles = (files: File[]) => {
    if (!offer(files)) addFiles(files);
  };
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const isTouch = useTouch();
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const submit = async () => {
    const content = value.trim();
    if (!content || busy) return;
    setBusy(true);
    const ok = await addText(content);
    setBusy(false);
    if (ok) {
      setValue('');
      if (textarea.current) textarea.current.style.height = '';
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Virtual keyboards have no Shift+Enter, so on touch the return key makes
    // a new line and the send button does the sending.
    if (e.key === 'Enter' && !e.shiftKey && !isTouch) {
      e.preventDefault();
      void submit();
    }
  };

  const onInput = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setValue(e.target.value);
    const el = e.target;
    el.style.height = '';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const onPickFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) takeFiles(files);
    e.target.value = '';
  };

  const pasteFromClipboard = async () => {
    try {
      const result = await readClipboard();
      if (result.kind === 'files') {
        takeFiles(result.files);
      } else if (result.kind === 'link' || result.kind === 'text') {
        const ok = await addText(result.content);
        if (ok) toast('success', result.kind === 'link' ? 'Link added.' : 'Text added.');
      } else {
        toast('info', 'Clipboard is empty — copy something first.');
      }
    } catch {
      toast('info', 'Clipboard blocked — paste into the text box instead.');
      textarea.current?.focus();
    }
  };

  return (
    <div className="composer">
      <div className="composer-inner">
        <button
          className="icon-btn composer-attach"
          onClick={() => fileInput.current?.click()}
          title="Upload files"
          aria-label="Upload files"
        >
          <Icon name="plus" size={22} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={onPickFiles}
          aria-hidden="true"
          tabIndex={-1}
        />
        <textarea
          ref={textarea}
          rows={1}
          value={value}
          maxLength={state.limits?.maxTextLength}
          enterKeyHint="enter"
          placeholder={isTouch ? 'Type or paste…' : 'Type or paste text, a link…'}
          onChange={onInput}
          onKeyDown={onKeyDown}
          aria-label="Add text or a link"
        />
        {value.trim() ? (
          <button
            className="icon-btn composer-send"
            onClick={() => void submit()}
            disabled={busy}
            title="Add to raasto"
            aria-label="Add to raasto"
          >
            <Icon name="check" size={20} />
          </button>
        ) : (
          canUseClipboardRead && (
            <button
              className="icon-btn"
              onClick={() => void pasteFromClipboard()}
              title="Paste from clipboard"
              aria-label="Paste from clipboard"
            >
              <Icon name="paste" size={20} />
            </button>
          )
        )}
      </div>
      <p className="composer-hint">
        {isTouch
          ? 'Tap + to add files · everything syncs live'
          : `Drop files anywhere · paste with ${navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl+'}V`}
      </p>
    </div>
  );
}
