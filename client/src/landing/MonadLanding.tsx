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

/* The same diagram composed for portrait: sources gather at the top, pass
   through the raasto, and fan out to the devices below. Percent coordinates
   in a 400×380 space so the pills land on the curve ends. */
const V_SOURCES = [
  { label: 'FILES', dot: '#ecda98', x: 27, y: 6.8 },
  { label: 'SCREENSHOTS', dot: '#ff9473', x: 70, y: 6.8 },
  { label: 'LINKS', dot: '#a0b5eb', x: 27, y: 19.5 },
  { label: 'TEXT', dot: '#a7fccd', x: 70, y: 19.5 },
];

const V_DEVICES = [
  { label: 'PHONE', x: 18, y: 92.6 },
  { label: 'LAPTOP', x: 50, y: 92.6 },
  { label: 'TABLET', x: 82, y: 92.6 },
];

const V_IN_PATHS = [
  'M 108 42 C 108 110, 200 120, 200 170',
  'M 280 42 C 280 110, 200 120, 200 170',
  'M 108 90 C 108 135, 200 140, 200 170',
  'M 280 90 C 280 135, 200 140, 200 170',
];

const V_OUT_PATHS = [
  'M 200 210 C 200 275, 72 280, 72 334',
  'M 200 210 C 200 275, 200 280, 200 334',
  'M 200 210 C 200 275, 328 280, 328 334',
];

/* The node markup is identical in both compositions. */
function RaastoNode() {
  return (
    <>
      <PathMark size={15} />
      {window.location.host}/<b>you</b>
      <em>
        <u /> LIVE
      </em>
    </>
  );
}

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
              style={{ animationDelay: `${0.26 + i * 0.04}s` }}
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
            style={{ top: `${s.y}%`, animationDelay: `${0.18 + i * 0.05}s` }}
          >
            <i style={{ background: s.dot }} />
            {s.label}
          </span>
        ))}

        <span className="rst-pill rst-node" style={{ animationDelay: '0.16s' }}>
          <RaastoNode />
        </span>

        {DEVICES.map((d, i) => (
          <span
            key={d.label}
            className="rst-pill rst-dev"
            style={{ top: `${d.y}%`, animationDelay: `${0.38 + i * 0.05}s` }}
          >
            {d.label}
          </span>
        ))}
      </div>

      {/* the same drawing, composed for portrait */}
      <div className="rst-canvas rst-canvas-v">
        <div className="rst-wash" aria-hidden="true" />
        <svg className="rst-lines" viewBox="0 0 400 380" aria-hidden="true">
          {[...V_IN_PATHS, ...V_OUT_PATHS].map((d, i) => (
            <path
              key={`vbase-${i}`}
              className="rst-line"
              d={d}
              pathLength={1}
              style={{ animationDelay: `${0.26 + i * 0.04}s` }}
            />
          ))}
          {[...V_IN_PATHS, ...V_OUT_PATHS].map((d, i) => (
            <path key={`vflow-${i}`} className="rst-flow" d={d} />
          ))}
        </svg>

        {V_SOURCES.map((s, i) => (
          <span
            key={s.label}
            className="rst-pill rst-vsrc"
            style={{ left: `${s.x}%`, top: `${s.y}%`, animationDelay: `${0.18 + i * 0.05}s` }}
          >
            <i style={{ background: s.dot }} />
            {s.label}
          </span>
        ))}

        <span className="rst-pill rst-node" style={{ animationDelay: '0.16s' }}>
          <RaastoNode />
        </span>

        {V_DEVICES.map((d, i) => (
          <span
            key={d.label}
            className="rst-pill rst-vdev"
            style={{ left: `${d.x}%`, top: `${d.y}%`, animationDelay: `${0.38 + i * 0.05}s` }}
          >
            {d.label}
          </span>
        ))}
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
          <h1 className="rst-h1 rst-in" style={{ animationDelay: '0.03s' }}>
            Everything finds <em>its raasta.</em>
          </h1>
          {/* the diagram below already names what travels, so the phone
              gets the promise and skips the inventory */}
          <p className="rst-sub rst-in" style={{ animationDelay: '0.09s' }}>
            <span className="rst-sub-long">
              Open one link on two devices. Drop files, paste screenshots, share links and text —
              Raasto carries it across, live. No accounts, no cloud drive, no cables.
            </span>
            <span className="rst-sub-short">
              Open one link on two devices. Whatever you drop on one appears on the other, live.
            </span>
          </p>
          <div className="rst-form rst-in" style={{ animationDelay: '0.14s' }}>
            <NameForm
              autoFocus={!window.matchMedia('(pointer: coarse)').matches}
              initialValue={invalidName ?? ''}
              initialTouched={Boolean(invalidName)}
              cta="OPEN RAASTO →"
            />
          </div>
        </section>

        <PathDiagram />

        <section className="rst-tags rst-in" style={{ animationDelay: '0.5s' }}>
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
