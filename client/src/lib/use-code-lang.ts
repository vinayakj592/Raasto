import { useEffect, useState } from 'react';

/**
 * Code detection in two honest halves, because measurement shows neither
 * alone works: highlight.js relevance grows with LENGTH (long English prose
 * outscores real Python), and grammar-guessing regexes are noise. So:
 * structure decides IF it's code — symbol density and indentation, which
 * prose measurably lacks — and highlight.js only supplies the label and the
 * coloring when confident. Uncertain code gets a plain CODE chip and stays
 * uncolored, never a wrong language.
 */

export function isCodeShaped(text: string): boolean {
  if (/^[{[]/.test(text.trim())) {
    try {
      JSON.parse(text);
      return true;
    } catch {
      // fall through to the structural checks
    }
  }
  const lines = text.split('\n');
  if (lines.length < 2) return false;
  const indented = lines.filter((l) => /^(\t| {2,})\S/.test(l)).length;
  const symbols = (text.match(/[{}();=<>$`]/g) ?? []).length / text.length;
  return indented >= 1 || symbols > 0.03;
}

export interface CodeVerdict {
  lang: string | null;
  /** hljs-generated markup (its own escaping) when the language is confident. */
  html: string | null;
}

const NONE: CodeVerdict = { lang: null, html: null };
const verdicts = new Map<string, CodeVerdict>();

export function useCodeLang(id: string, content: string | null): CodeVerdict {
  const [verdict, setVerdict] = useState<CodeVerdict>(() => verdicts.get(id) ?? NONE);

  useEffect(() => {
    if (verdicts.has(id)) {
      setVerdict(verdicts.get(id)!);
      return;
    }
    const text = content ?? '';
    if (text.length < 24 || text.length > 20_000 || !isCodeShaped(text)) {
      verdicts.set(id, NONE);
      return;
    }
    let cancelled = false;
    void import('highlight.js/lib/common').then(({ default: hljs }) => {
      if (cancelled) return;
      let v: CodeVerdict = { lang: 'CODE', html: null };
      try {
        const result = hljs.highlightAuto(text);
        if ((result.relevance ?? 0) >= 5 && result.language) {
          v = { lang: result.language.toUpperCase(), html: result.value };
        }
      } catch {
        // structure already said code; the generic chip stands
      }
      verdicts.set(id, v);
      setVerdict(v);
    });
    return () => {
      cancelled = true;
    };
  }, [id, content]);

  return verdict;
}
