import { useEffect, useRef, useState } from 'react';

/**
 * A lightweight code editor: a transparent textarea over a live-highlighted
 * <pre> with identical metrics. The caret and selection belong to the real
 * textarea; the colors come from highlight.js re-running on each edit.
 */
export function CodeArea({
  value,
  onChange,
  maxLength,
  ariaLabel,
  autoFocus = false,
}: {
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  ariaLabel: string;
  autoFocus?: boolean;
}) {
  const [html, setHtml] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const hljsRef = useRef<typeof import('highlight.js/lib/common').default | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import('highlight.js/lib/common').then(({ default: hljs }) => {
      if (cancelled) return;
      hljsRef.current = hljs;
      rehighlight(value);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rehighlight = (text: string) => {
    const hljs = hljsRef.current;
    if (!hljs || text.length > 30_000) {
      setHtml(null);
      return;
    }
    try {
      setHtml(hljs.highlightAuto(text).value);
    } catch {
      setHtml(null);
    }
  };

  const syncScroll = () => {
    const ta = taRef.current;
    const pre = preRef.current;
    if (ta && pre) {
      pre.scrollTop = ta.scrollTop;
      pre.scrollLeft = ta.scrollLeft;
    }
  };

  return (
    <div className="codearea">
      <pre ref={preRef} className="codearea-pre hljs" aria-hidden="true">
        {html !== null ? (
          // hljs escapes its input; its markup is safe to inject
          <code dangerouslySetInnerHTML={{ __html: `${html}\n` }} />
        ) : (
          <code>{`${value}\n`}</code>
        )}
      </pre>
      <textarea
        ref={taRef}
        className="codearea-input"
        value={value}
        maxLength={maxLength}
        onChange={(e) => {
          onChange(e.target.value);
          rehighlight(e.target.value);
        }}
        onScroll={syncScroll}
        onKeyDown={(e) => {
          // Tab indents instead of leaving the field — it's an editor here
          if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            const ta = e.currentTarget;
            const { selectionStart: s, selectionEnd: end } = ta;
            const next = `${value.slice(0, s)}  ${value.slice(end)}`;
            onChange(next);
            rehighlight(next);
            requestAnimationFrame(() => {
              ta.selectionStart = ta.selectionEnd = s + 2;
            });
          }
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        // eslint-disable-next-line jsx-a11y/no-autofocus -- a modal editor's field
        autoFocus={autoFocus}
        aria-label={ariaLabel}
      />
    </div>
  );
}
