const PATHS: Record<string, string> = {
  file: 'M14 3v5h5M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm5 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm-6 6 5-5 3 3 4-4 6 6',
  film: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm3 0v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4',
  music: 'M9 18a2.5 2.5 0 1 1-2.5-2.5H9V5l10-2v12.5a2.5 2.5 0 1 1-2.5-2.5H19',
  archive: 'M3 4h18v4H3V4Zm1 4v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V8M10 12h4',
  code: 'm8 8-5 4 5 4M16 8l5 4-5 4M13 5l-2 14',
  pdf: 'M14 3v5h5M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm2 12h1.5a1.5 1.5 0 0 0 0-3H8v6m6-6v6m0-3h2',
  link: 'M10 14a4 4 0 0 0 6 .4l2.6-2.6a4 4 0 1 0-5.7-5.6L11.5 7.5M14 10a4 4 0 0 0-6-.4l-2.6 2.6a4 4 0 1 0 5.7 5.6l1.4-1.3',
  text: 'M4 6h16M4 12h16M4 18h10',
  download: 'M12 3v12m0 0 5-5m-5 5-5-5M4 19h16',
  copy: 'M9 9h11v11H9V9Zm-2 6H4V4h11v3',
  dots: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  qr: 'M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h2.5v2.5H14V14Zm3.5 3.5H20V20h-2.5v-2.5ZM14 20h.01M20 14h.01',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6',
  edit: 'M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17l-1 4Zm11-13 3 3',
  external: 'M14 4h6v6m0-6L10 14M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
  x: 'm6 6 12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  paste: 'M9 4h6v3H9V4Zm6 1h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3',
  upload: 'M12 17V5m0 0 5 5m-5-5-5 5M4 19h16',
  check: 'm4 13 5 5L20 7',
  lock: 'M6 11V8a6 6 0 0 1 12 0v3M5 11h14v9H5v-9Zm7 3v3',
  unlock: 'M6 11V8a6 6 0 0 1 11.4-2.6M5 11h14v9H5v-9Zm7 3v3',
  alert: 'M12 8v5m0 3.5v.5m9-9.5v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9l7-5a3.5 3.5 0 0 1 4 0l7 5Z',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4',
  chevron: 'm6 9 6 6 6-6',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  grid: 'M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z',
  list: 'M8 6h13M8 12h13M8 18h13M4 6h.01M4 12h.01M4 18h.01',
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name] ?? PATHS.file!} />
    </svg>
  );
}

export function mimeIcon(mime: string | null): string {
  if (!mime) return 'file';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'film';
  if (mime.startsWith('audio/')) return 'music';
  if (mime === 'application/pdf') return 'pdf';
  if (
    mime.includes('zip') ||
    mime.includes('tar') ||
    mime.includes('compressed') ||
    mime.includes('7z')
  )
    return 'archive';
  if (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript')
  )
    return 'code';
  return 'file';
}
