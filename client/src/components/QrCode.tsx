import { useMemo } from 'react';
import { encode } from 'uqr';

const INK = '#242424';
const ACCENT = '#2b59d1';

function inFinder(x: number, y: number, size: number): boolean {
  return (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
}

/** One corner eye: rounded ring + Lake Blue pupil, echoing the brand glyph. */
function Eye({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <path
        fillRule="evenodd"
        fill={INK}
        d="M2.4 0h2.2A2.4 2.4 0 0 1 7 2.4v2.2A2.4 2.4 0 0 1 4.6 7H2.4A2.4 2.4 0 0 1 0 4.6V2.4A2.4 2.4 0 0 1 2.4 0Zm.4 1A1.8 1.8 0 0 0 1 2.8v1.4A1.8 1.8 0 0 0 2.8 6h1.4A1.8 1.8 0 0 0 6 4.2V2.8A1.8 1.8 0 0 0 4.2 1H2.8Z"
      />
      <rect x="2" y="2" width="3" height="3" rx="1.1" fill={ACCENT} />
    </g>
  );
}

/**
 * The raasta QR: data modules as road-dots, brand eyes, and the path
 * glyph resting in the middle. ECC is H, so the badge's occlusion and
 * the rounded styling stay well inside the damage the format absorbs.
 * Rendered locally — nothing leaves the browser.
 */
export function QrCode({ text, className = '' }: { text: string; className?: string }) {
  const qr = useMemo(() => encode(text, { ecc: 'H', border: 0 }), [text]);
  const { size, data } = qr;

  const badge = size * 0.26; // ≈6.8% of the area, comfortably under ECC-H margins
  const badgeAt = (size - badge) / 2;
  const dots: React.ReactElement[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y]![x] || inFinder(x, y, size)) continue;
      // leave the badge's footprint clean so the glyph sits on quiet paper
      const cx = x + 0.5;
      const cy = y + 0.5;
      if (
        cx > badgeAt - 0.15 &&
        cx < badgeAt + badge + 0.15 &&
        cy > badgeAt - 0.15 &&
        cy < badgeAt + badge + 0.15
      ) {
        continue;
      }
      dots.push(<circle key={`${x}-${y}`} cx={cx} cy={cy} r={0.44} fill={INK} />);
    }
  }

  return (
    <div className={`qr ${className}`} role="img" aria-label={`QR code for ${text}`}>
      <svg viewBox={`0 0 ${size} ${size}`} xmlns="http://www.w3.org/2000/svg">
        {dots}
        <Eye x={0} y={0} />
        <Eye x={size - 7} y={0} />
        <Eye x={0} y={size - 7} />
        <rect
          x={badgeAt}
          y={badgeAt}
          width={badge}
          height={badge}
          rx={badge * 0.28}
          fill="#ffffff"
          stroke="#e2ddd7"
          strokeWidth="0.15"
        />
        <svg
          viewBox="0 0 32 32"
          x={badgeAt + badge * 0.16}
          y={badgeAt + badge * 0.16}
          width={badge * 0.68}
          height={badge * 0.68}
        >
          <path
            d="M6 26 C 6 12, 26 20, 26 6"
            stroke={ACCENT}
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeDasharray="0.1 6.4"
            fill="none"
          />
          <circle cx="6" cy="26" r="3.6" fill={INK} />
          <circle cx="26" cy="6" r="3.6" fill={ACCENT} />
        </svg>
      </svg>
    </div>
  );
}
