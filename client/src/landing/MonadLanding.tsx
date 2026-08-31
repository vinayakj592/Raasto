import { useLocation } from 'react-router';
import { NameForm } from './NameForm.js';
import './monad.css';

/* The path glyph: two endpoints joined by a dotted route. */
function PathMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path
        d="M6 26 C 6 12, 26 20, 26 6"
        stroke="#2b59d1"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeDasharray="0.1 6.4"
      />
      <circle cx="6" cy="26" r="3.4" fill="#242424" />
      <circle cx="26" cy="6" r="3.4" fill="#2b59d1" />
    </svg>
  );
}

const SOURCES = [
  { label: 'FILES', dot: '#ecda98', y: 14 },
  { label: 'SCREENSHOTS', dot: '#ff9473', y: 38.5 },
  { label: 'LINKS', dot: '#a0b5eb', y: 63 },
  { label: 'TEXT', dot: '#a7fccd', y: 87.5 },
];

const DEVICES = [
  { label: 'PHONE', y: 22 },
  { label: 'LAPTOP', y: 50 },
  { label: 'TABLET', y: 78 },
];

/* Hand-authored curves in the same 1000×400 space the pills are placed in. */
const IN_PATHS = [
  'M 218 56 C 310 56, 320 200, 396 200',
  'M 218 154 C 300 154, 315 200, 396 200',
  'M 218 252 C 300 252, 315 200, 396 200',
  'M 218 350 C 310 350, 320 200, 396 200',
];

const OUT_PATHS = [
  'M 604 200 C 690 200, 700 88, 782 88',
  'M 604 200 C 700 200, 700 200, 782 200',
  'M 604 200 C 690 200, 700 312, 782 312',
];

function PathDiagram() {
  return (
    <figure className="rst-diagram" aria-label="Files, screenshots, links, and text route through your raasto to every device">
      <div className="rst-canvas">
        <div className="rst-wash" aria-hidden="true" />
        <svg className="rst-lines" viewBox="0 0 1000 400" aria-hidden="true">
          {[...IN_PATHS, ...OUT_PATHS].map((d, i) => (
            <path
              key={`base-${i}`}
              className="rst-line"
              d={d}
              pathLength={1}
              style={{ animationDelay: `${0.5 + i * 0.08}s` }}
            />
          ))}
          {[...IN_PATHS, ...OUT_PATHS].map((d, i) => (
            <path key={`flow-${i}`} className="rst-flow" d={d} />
          ))}
        </svg>

        {SOURCES.map((s, i) => (
          <span
            key={s.label}
            className="rst-pill rst-src"
            style={{ top: `${s.y}%`, animationDelay: `${0.35 + i * 0.08}s` }}
          >
            <i style={{ background: s.dot }} />
            {s.label}
          </span>
        ))}

        <span className="rst-pill rst-node" style={{ animationDelay: '0.3s' }}>
          <PathMark size={15} />
          {window.location.host}/<b>you</b>
          <em>
            <u /> LIVE
          </em>
        </span>

        {DEVICES.map((d, i) => (
          <span
            key={d.label}
            className="rst-pill rst-dev"
            style={{ top: `${d.y}%`, animationDelay: `${0.75 + i * 0.08}s` }}
          >
            {d.label}
          </span>
        ))}
      </div>

      {/* vertical fallback for small screens */}
      <div className="rst-stack" aria-hidden="true">
        <div className="rst-stack-row">
          {SOURCES.map((s) => (
            <span key={s.label} className="rst-pill">
              <i style={{ background: s.dot }} />
              {s.label}
            </span>
          ))}
        </div>
        <span className="rst-stack-line" />
        <span className="rst-pill rst-node">
          <PathMark size={15} />
          {window.location.host}/<b>you</b>
          <em>
            <u /> LIVE
          </em>
        </span>
        <span className="rst-stack-line" />
        <div className="rst-stack-row">
          {DEVICES.map((d) => (
            <span key={d.label} className="rst-pill">
              {d.label}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

export function MonadLanding() {
  const location = useLocation();
  const invalidName = (location.state as { invalidName?: string } | null)?.invalidName;

  return (
    <div className="rst">
      <header className="rst-nav">
        <a className="rst-brand" href="/">
          <PathMark />
          <span>raasto</span>
        </a>
      </header>

      <main className="rst-main">
        <section className="rst-hero">
          <h1 className="rst-h1 rst-in" style={{ animationDelay: '0.05s' }}>
            Everything finds <em>its raasta.</em>
          </h1>
          <p className="rst-sub rst-in" style={{ animationDelay: '0.16s' }}>
            Open one link on two devices. Drop files, paste screenshots, share links and text —
            Raasto carries it across, live. No accounts, no cloud drive, no cables.
          </p>
          <div className="rst-form rst-in" style={{ animationDelay: '0.26s' }}>
            <NameForm
              autoFocus={!window.matchMedia('(pointer: coarse)').matches}
              initialValue={invalidName ?? ''}
              initialTouched={Boolean(invalidName)}
              cta="OPEN RAASTO →"
            />
          </div>
        </section>

        <PathDiagram />

        <section className="rst-tags rst-in" style={{ animationDelay: '0.9s' }}>
          <span className="rst-tag">NO ACCOUNTS</span>
          <span className="rst-tag">SYNCS LIVE</span>
          <span className="rst-tag">ANY FILE · 100 MB</span>
          <span className="rst-tag">SELF-DESTRUCTS · 72H</span>
        </section>
      </main>

      <footer className="rst-foot">
        <span>RAASTO — A HAND-OFF POINT, NOT A CLOUD</span>
        <span className="rst-foot-mid">ANYONE WITH YOUR LINK CAN VIEW IT</span>
        <span>MADE FOR THE SPACE BETWEEN DEVICES</span>
      </footer>
    </div>
  );
}
