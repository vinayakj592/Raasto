import { detectLink } from '@raasto/shared';

export type PasteClassification =
  | { kind: 'files'; files: File[] }
  | { kind: 'link'; content: string }
  | { kind: 'text'; content: string }
  | { kind: 'empty' };

/** Classifies a browser paste event: screenshot/file blobs win, then link vs text. */
export function classifyPaste(data: DataTransfer | null): PasteClassification {
  if (!data) return { kind: 'empty' };
  const files = Array.from(data.files);
  if (files.length > 0) return { kind: 'files', files };
  const text = data.getData('text/plain');
  if (!text || text.trim().length === 0) return { kind: 'empty' };
  const url = detectLink(text);
  if (url) return { kind: 'link', content: url };
  return { kind: 'text', content: text };
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return target.isContentEditable;
}

/** Reads the clipboard via the async API (requires a user gesture on mobile). */
export async function readClipboard(): Promise<PasteClassification> {
  if (!navigator.clipboard) return { kind: 'empty' };
  try {
    if (navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      let text: string | null = null;
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] ?? 'png';
          files.push(new File([blob], `pasted-image.${ext}`, { type: imageType }));
        } else if (item.types.includes('text/plain')) {
          text = await (await item.getType('text/plain')).text();
        }
      }
      if (files.length > 0) return { kind: 'files', files };
      if (text && text.trim()) {
        const url = detectLink(text);
        return url ? { kind: 'link', content: url } : { kind: 'text', content: text };
      }
      return { kind: 'empty' };
    }
    const text = await navigator.clipboard.readText();
    if (text && text.trim()) {
      const url = detectLink(text);
      return url ? { kind: 'link', content: url } : { kind: 'text', content: text };
    }
  } catch {
    throw new Error('clipboard-denied');
  }
  return { kind: 'empty' };
}

/**
 * The pre-async-clipboard copy: select hidden text, `execCommand('copy')`.
 * It is the only path that works on an origin the browser does not consider
 * secure — a self-hosted box on plain http, a phone pointed at a dev machine
 * — where `navigator.clipboard` does not exist at all. Must run inside the
 * click's user activation, so callers reach it without awaiting first.
 */
function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  // off-screen but not display:none — a hidden element cannot hold a selection
  ta.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;' +
    'opacity:0;font-size:16px;pointer-events:none;';
  document.body.appendChild(ta);

  const selection = document.getSelection();
  const previous = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  // iOS ignores .select() on a readonly field; a range over the node works
  const range = document.createRange();
  range.selectNodeContents(ta);
  selection?.removeAllRanges();
  selection?.addRange(range);
  ta.setSelectionRange(0, text.length);

  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }

  ta.remove();
  selection?.removeAllRanges();
  if (previous) selection?.addRange(previous);
  return ok;
}

export async function copyText(text: string): Promise<void> {
  // Reach the fallback synchronously when there is no API to try: awaiting a
  // rejection first spends the user activation the legacy path needs.
  if (!navigator.clipboard?.writeText) {
    if (legacyCopy(text)) return;
    throw new Error('copy-failed');
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (legacyCopy(text)) return;
    throw new Error('copy-failed');
  }
}

export async function copyImage(blobUrl: string): Promise<void> {
  // no legacy path for binary — execCommand only ever moved text
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('unsupported-image-copy');
  }
  const res = await fetch(blobUrl);
  const blob = await res.blob();
  // ClipboardItem image support is effectively PNG-only across browsers
  if (blob.type === 'image/png') {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return;
  }
  throw new Error('unsupported-image-copy');
}
