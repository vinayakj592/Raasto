import { useEffect, useMemo, useState } from 'react';
import type { Item } from '@raasto/shared';
import {
  TEXT_HIGHLIGHT_MAX_BYTES,
  TEXT_HIGHLIGHT_MAX_LINES,
  TEXT_PREVIEW_FETCH_BYTES,
} from '@raasto/shared';
import { useStore } from '../state/StoreProvider.js';
import { api } from '../lib/api.js';
import { copyText } from '../lib/clipboard.js';
import { formatBytes } from '../lib/format.js';
import { useLockBodyScroll } from '../lib/useLockBodyScroll.js';
import { useTouch } from '../lib/useTouch.js';
import { Icon, mimeIcon } from './Icon.js';
import { useToast } from './Toaster.js';

export function canPreviewInModal(item: Item): boolean {
  if (item.type === 'image' || item.type === 'text') return true;
  if (item.type !== 'file' || !item.mime) return false;
  return (
    item.mime === 'application/pdf' ||
    item.mime.startsWith('video/') ||
    item.mime.startsWith('audio/') ||
    item.mime.startsWith('text/') ||
    item.mime.includes('json') ||
    item.mime.includes('xml') ||
    item.mime.includes('javascript')
  );
}

function HighlightedText({ content }: { content: string }) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const lines = content.split('\n').length;
    if (content.length > TEXT_HIGHLIGHT_MAX_BYTES || lines > TEXT_HIGHLIGHT_MAX_LINES) {
      setHtml(null);
      return;
    }
    // clear the previous item's markup right away — arrow-key navigation
    // reuses this component instance, and stale highlight is worse than a
    // brief flash of plain text
    setHtml(null);
    void import('highlight.js/lib/common').then(({ default: hljs }) => {
      if (cancelled) return;
      try {
        const result = hljs.highlightAuto(content);
        // hljs escapes its input; its output is safe to inject
        setHtml((result.relevance ?? 0) >= 5 ? result.value : null);
      } catch {
        setHtml(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [content]);

  if (html) {
    return <pre className="preview-text hljs" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <pre className="preview-text">{content}</pre>;
}

function FileTextPreview({ item }: { item: Item }) {
  const { name } = useStore();
  const [state, setState] = useState<{ text: string | null; error: boolean }>({
    text: null,
    error: false,
  });

  useEffect(() => {
    let cancelled = false;
    const headers: HeadersInit = {};
    if (item.size > TEXT_PREVIEW_FETCH_BYTES) {
      headers.range = `bytes=0-${TEXT_PREVIEW_FETCH_BYTES - 1}`;
    }
    fetch(api.blobUrl(name, item.id), { headers })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('failed'))))
      .then((text) => {
        if (!cancelled) setState({ text, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ text: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [name, item.id, item.size]);

  if (state.error) return <p className="muted">Could not load a preview.</p>;
  if (state.text === null) return <div className="spinner" aria-label="Loading preview" />;
  return (
    <>
      {item.size > TEXT_PREVIEW_FETCH_BYTES && (
        <p className="preview-truncated">
          Showing the first {formatBytes(TEXT_PREVIEW_FETCH_BYTES)} — download for the full file.
        </p>
      )}
      <HighlightedText content={state.text} />
    </>
  );
}

export function PreviewModal({
  item,
  onClose,
  onNavigate,
}: {
  item: Item;
  onClose: () => void;
  onNavigate: (item: Item) => void;
}) {
  const { name, state } = useStore();
  const { toast } = useToast();
  const blobUrl = api.blobUrl(name, item.id);
  useLockBodyScroll();
  const touch = useTouch();

  const previewables = useMemo(
    () => state.items.filter(canPreviewInModal),
    [state.items],
  );
  const index = previewables.findIndex((i) => i.id === item.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onNavigate(previewables[index - 1]!);
      if (e.key === 'ArrowRight' && index >= 0 && index < previewables.length - 1) {
        onNavigate(previewables[index + 1]!);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, previewables, onClose, onNavigate]);

  const mime = item.mime ?? '';
  let content;
  if (item.type === 'image') {
    content = <img className="preview-media" src={blobUrl} alt={item.name ?? 'image'} />;
  } else if (item.type === 'text' || item.type === 'link') {
    content = <HighlightedText content={item.content ?? ''} />;
  } else if (mime.startsWith('video/')) {
    content = <video className="preview-media" src={blobUrl} controls autoPlay playsInline />;
  } else if (mime.startsWith('audio/')) {
    content = <audio className="preview-audio" src={blobUrl} controls autoPlay />;
  } else if (mime === 'application/pdf') {
    // Phones have no in-frame PDF viewer: the iframe renders a broken-page
    // glyph and nothing else. navigator.pdfViewerEnabled says so directly;
    // older browsers that lack it fall back to "is this a touch device".
    const canEmbed =
      'pdfViewerEnabled' in navigator ? navigator.pdfViewerEnabled !== false : !touch;
    content = canEmbed ? (
      // the server serves PDFs inline without the CSP sandbox, so the
      // browser's built-in viewer renders inside the frame
      <iframe className="preview-pdf" src={blobUrl} title={item.name ?? 'PDF preview'} />
    ) : (
      <div className="preview-fallback">
        <Icon name="pdf" size={48} />
        <p>{item.name ?? item.id}</p>
        <p className="muted">{formatBytes(item.size)} · PDF</p>
        <a className="preview-open" href={blobUrl} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={15} /> OPEN PDF
        </a>
      </div>
    );
  } else if (canPreviewInModal(item)) {
    content = <FileTextPreview item={item} />;
  } else {
    content = (
      <div className="preview-fallback">
        <Icon name={mimeIcon(mime)} size={48} />
        <p>{item.name ?? item.id}</p>
        <p className="muted">
          {formatBytes(item.size)} · {mime || 'unknown type'}
        </p>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal preview-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <span className="modal-title" title={item.name ?? undefined}>
            {item.name ?? (item.type === 'text' ? 'Text' : item.type === 'link' ? 'Link' : 'File')}
          </span>
          <div className="modal-header-actions">
            {(item.type === 'text' || item.type === 'link') && (
              <button
                className="icon-btn"
                onClick={() =>
                  void copyText(item.content ?? '').then(
                    () => toast('success', 'Copied.'),
                    () => toast('error', 'Could not copy.'),
                  )
                }
                title="Copy"
                aria-label="Copy content"
              >
                <Icon name="copy" />
              </button>
            )}
            {item.type === 'link' && (
              <a
                className="icon-btn"
                href={item.content ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                title="Open link"
                aria-label="Open link in new tab"
              >
                <Icon name="external" />
              </a>
            )}
            {(item.type === 'file' || item.type === 'image') && (
              <a
                className="icon-btn"
                href={api.blobUrl(name, item.id, true)}
                title="Download"
                aria-label="Download"
              >
                <Icon name="download" />
              </a>
            )}
            <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close preview">
              <Icon name="x" />
            </button>
          </div>
        </header>
        <div className="modal-content">{content}</div>
        {previewables.length > 1 && index >= 0 && (
          <footer className="preview-nav">
            <button
              className="icon-btn"
              disabled={index === 0}
              onClick={() => onNavigate(previewables[index - 1]!)}
              aria-label="Previous item"
            >
              ←
            </button>
            <span className="muted">
              {index + 1} / {previewables.length}
            </span>
            <button
              className="icon-btn"
              disabled={index === previewables.length - 1}
              onClick={() => onNavigate(previewables[index + 1]!)}
              aria-label="Next item"
            >
              →
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
