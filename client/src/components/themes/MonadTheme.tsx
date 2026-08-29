import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Item } from '@raasto/shared';
import { useStore } from '../../state/StoreProvider.js';
import { api } from '../../lib/api.js';
import { copyText } from '../../lib/clipboard.js';
import { formatBytes, formatRelativeTime } from '../../lib/format.js';
import { dayLabel } from '../../lib/feed.js';
import { useCodeLang } from '../../lib/use-code-lang.js';
import { ActionButton, ActionLink } from '../CardActions.js';
import { Icon, mimeIcon } from '../Icon.js';
import { useToast } from '../Toaster.js';
import { useTouch } from '../../lib/useTouch.js';
import { ActionSheet, type SheetAction } from '../ActionSheet.js';

export type Tab = 'all' | 'image' | 'file' | 'link' | 'text';

/* the landing diagram's pill vocabulary, reused as filters */
export const MND_TABS: Array<{ key: Tab; label: string; dot: string }> = [
  { key: 'all', label: 'EVERYTHING', dot: '#2b59d1' },
  { key: 'image', label: 'IMAGES', dot: '#ff9473' },
  { key: 'file', label: 'FILES', dot: '#ecda98' },
  { key: 'link', label: 'LINKS', dot: '#a0b5eb' },
  { key: 'text', label: 'TEXT', dot: '#a7fccd' },
];

export const WASH: Record<Item['type'], string> = {
  image:
    'radial-gradient(circle at 84% 10%, rgba(255, 148, 115, 0.26), transparent 58%), radial-gradient(circle at 4% 96%, rgba(236, 218, 152, 0.18), transparent 52%)',
  file: 'radial-gradient(circle at 84% 10%, rgba(236, 218, 152, 0.34), transparent 58%), radial-gradient(circle at 4% 96%, rgba(255, 148, 115, 0.14), transparent 52%)',
  link: 'radial-gradient(circle at 84% 10%, rgba(160, 181, 235, 0.32), transparent 58%), radial-gradient(circle at 4% 96%, rgba(167, 252, 205, 0.16), transparent 52%)',
  text: 'radial-gradient(circle at 84% 10%, rgba(167, 252, 205, 0.32), transparent 58%), radial-gradient(circle at 4% 96%, rgba(160, 181, 235, 0.16), transparent 52%)',
};

export const DOT: Record<Item['type'], string> = {
  image: '#ff9473',
  file: '#ecda98',
  link: '#a0b5eb',
  text: '#a7fccd',
};

function Acts({
  item,
  onEdit,
  onDelete,
}: {
  item: Item;
  onEdit: (i: Item) => void;
  onDelete: (i: Item) => void;
}) {
  const { name } = useStore();
  const { toast } = useToast();
  const touch = useTouch();
  const [sheet, setSheet] = useState(false);
  const copy = (text: string) =>
    void copyText(text)
      .then(() => toast('success', 'Copied.'))
      .catch(() => toast('error', 'Could not copy.'));

  if (!touch) {
    return (
      <span className="hov-acts" onClick={(e) => e.stopPropagation()}>
        {(item.type === 'file' || item.type === 'image') && (
          <ActionLink icon="download" label="Download" href={api.blobUrl(name, item.id, true)} download />
        )}
        {(item.type === 'text' || item.type === 'link') && (
          <>
            <ActionButton icon="copy" label="Copy" onClick={() => copy(item.content ?? '')} />
            <ActionButton icon="edit" label="Edit" onClick={() => onEdit(item)} />
          </>
        )}
        <ActionButton icon="trash" label="Delete" onClick={() => onDelete(item)} />
      </span>
    );
  }

  // Mobile: one primary action + everything else behind the kebab.
  const editable = item.type === 'text' || item.type === 'link';
  const sheetActions: SheetAction[] = [
    ...(item.type === 'link'
      ? [{ icon: 'external', label: 'Open link', onClick: () => window.open(item.content ?? '', '_blank', 'noopener,noreferrer') }]
      : []),
    ...(editable ? [{ icon: 'edit', label: 'Edit', onClick: () => onEdit(item) }] : []),
    { icon: 'trash', label: 'Delete', danger: true, onClick: () => onDelete(item) },
  ];
  return (
    <span className="hov-acts touch" onClick={(e) => e.stopPropagation()}>
      {item.type === 'file' || item.type === 'image' ? (
        <ActionLink icon="download" label="Download" href={api.blobUrl(name, item.id, true)} download />
      ) : (
        <ActionButton icon="copy" label="Copy" onClick={() => copy(item.content ?? '')} />
      )}
      <ActionButton icon="dots" label="More actions" onClick={() => setSheet(true)} />
      {sheet &&
        createPortal(
          <ActionSheet
            title={item.name ?? item.meta.title ?? (item.content ?? '').slice(0, 44) ?? undefined}
            actions={sheetActions}
            onClose={() => setSheet(false)}
          />,
          document.body,
        )}
    </span>
  );
}


/** One Monad card, reusable across the Monad variants. */
export function MonadCard({
  item,
  className = '',
  style,
  onPreview,
  onEdit,
  onDelete,
}: {
  item: Item;
  className?: string;
  style?: React.CSSProperties;
  onPreview: (i: Item) => void;
  onEdit: (i: Item) => void;
  onDelete: (i: Item) => void;
}) {
  const { name } = useStore();
  const stamp = new Date(item.createdAt).toLocaleString();
  const code = useCodeLang(item.id, item.type === 'text' ? item.content : null);
  const open = () =>
    item.type === 'link'
      ? window.open(item.content ?? '', '_blank', 'noopener,noreferrer')
      : onPreview(item);
  return (
    <article
      className={`mnd-card hov ${className}`}
      style={{ ...style, '--wash': WASH[item.type], '--tint': DOT[item.type] } as React.CSSProperties}
      onClick={open}
      // the card's primary action must be reachable without a mouse
      role={item.type === 'link' ? 'link' : 'button'}
      tabIndex={0}
      aria-label={item.name ?? item.meta.title ?? (item.type === 'text' ? 'Text note' : item.type)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          open();
        }
      }}
    >
      <Acts item={item} onEdit={onEdit} onDelete={onDelete} />
      {item.type === 'image' ? (
        <>
          <img
            className="mnd-img"
            src={api.blobUrl(name, item.id)}
            alt={item.name ?? 'image'}
            loading="lazy"
            ref={(el) => {
              if (el?.complete) el.classList.add('loaded');
            }}
            onLoad={(e) => e.currentTarget.classList.add('loaded')}
          />
          <footer>
            <b>{item.name ?? 'image'}</b>
            <em title={stamp}>
              {formatBytes(item.size)} · {formatRelativeTime(item.createdAt)}
            </em>
          </footer>
        </>
      ) : item.type === 'text' ? (
        <>
          {code.html ? (
            <pre
              className="mnd-text code hljs"
              // hljs escapes its input; its markup is safe to inject
              dangerouslySetInnerHTML={{ __html: code.html }}
            />
          ) : (
            <p className={`mnd-text${code.lang ? ' code' : ''}`}>{item.content}</p>
          )}
          <footer>
            {code.lang && <span className="mnd-lang">{code.lang}</span>}
            <em title={stamp}>{formatRelativeTime(item.createdAt)}</em>
          </footer>
        </>
      ) : item.type === 'link' ? (
        <>
          <div className="mnd-nodecard">
            <span className="mnd-pillico" style={{ background: '#eef2fc', color: '#2b59d1' }}>
              {item.meta.iconMime ? (
                <img
                  className="mnd-favicon"
                  src={api.iconUrl(name, item.id)}
                  alt=""
                  loading="lazy"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <Icon name="link" size={17} />
              )}
            </span>
            <span className="mnd-nodetext">
              <b>{item.meta.title ?? (item.meta.host ?? 'link').replace(/^www\./, '')}</b>
              <em>{item.content}</em>
            </span>
            <span className="mnd-chip">OPEN ↗</span>
          </div>
          <footer>
            <em title={stamp}>{formatRelativeTime(item.createdAt)}</em>
          </footer>
        </>
      ) : (
        <>
          <div className="mnd-nodecard">
            <span className="mnd-pillico" style={{ background: '#faf3dd', color: '#8d6a35' }}>
              <Icon name={mimeIcon(item.mime)} size={17} />
            </span>
            <span className="mnd-nodetext">
              <b>{item.name ?? item.id}</b>
              <em>
                {fileKind(item)} · {formatBytes(item.size)}
                {item.meta.entries !== undefined
                  ? ` · ${item.meta.entries} file${item.meta.entries === 1 ? '' : 's'} inside`
                  : ''}
              </em>
            </span>
            <span className="mnd-chip">VIEW</span>
          </div>
          {item.meta.snippet && <p className="mnd-snippet">{item.meta.snippet}</p>}
          <footer>
            <em title={stamp}>{formatRelativeTime(item.createdAt)}</em>
          </footer>
        </>
      )}
    </article>
  );
}

/** Shared Monad header (serif greeting + landing-pill filters). */
export function MndHeader({
  tab,
  setTab,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
}) {
  const { state } = useStore();
  const typesPresent = new Set(state.items.map((i) => i.type)).size;
  const tabsRef = useRef<HTMLElement | null>(null);

  // the chip row scrolls on phones — never leave the active chip off-screen
  useEffect(() => {
    const el = tabsRef.current?.querySelector('.active');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  return (
    <header className="mnd-head">
      <h1 className="mnd-in">
        Everything here found <em>its raasta.</em>
      </h1>
      <p className="mnd-in" style={{ animationDelay: '0.1s' }}>
        {state.items.length} item{state.items.length === 1 ? '' : 's'} · live on every device
      </p>
      {typesPresent > 1 && (
      <nav
        className="mnd-tabs mnd-in"
        ref={tabsRef}
        style={{ animationDelay: '0.18s' }}
        aria-label="Filter"
      >
        {MND_TABS.map((t) => {
          const count =
            t.key === 'all' ? state.items.length : state.items.filter((i) => i.type === t.key).length;
          if (t.key !== 'all' && count === 0) return null;
          return (
            <button
              key={t.key}
              className={tab === t.key ? 'active' : ''}
              style={{ '--dot': t.dot } as React.CSSProperties}
              onClick={() => setTab(t.key)}
            >
              <i style={{ background: t.dot }} />
              {t.label}
              <em>{count}</em>
            </button>
          );
        })}
      </nav>
      )}
    </header>
  );
}

/**
 * Monad inner theme: the route view. A dotted raasta runs down the page
 * and every item is a stop along it — the landing's diagram, continued.
 * The spine fills as you travel it; a packet of light rides the line.
 */

/** "PDF", "ZIP", "MP4" — the extension as a fact, from name or mime. */
function fileKind(item: Item): string {
  const ext = item.name?.match(/\.([a-z0-9]{1,5})$/i)?.[1];
  if (ext) return ext.toUpperCase();
  const sub = item.mime?.split('/')[1] ?? 'file';
  return sub.replace(/^x-|^vnd\..*\.|\+.*$/g, '').slice(0, 6).toUpperCase();
}

const NODE_ICON: Record<Item['type'], string> = {
  image: 'image',
  file: 'file',
  link: 'link',
  text: 'text',
};

export function MonadTheme({
  onPreview,
  onEdit,
  onDelete,
}: {
  onPreview: (item: Item) => void;
  onEdit: (item: Item) => void;
  onDelete: (item: Item) => void;
}) {
  const { state, name, uploads, retryUpload, cancelUpload } = useStore();
  const [tab, setTab] = useState<Tab>('all');
  const routeRef = useRef<HTMLDivElement>(null);
  const [showOrigin, setShowOrigin] = useState(false);
  const [arrivedId, setArrivedId] = useState<string | null>(null);
  const prevCount = useRef(state.items.length);
  // Items present when the route first rendered use the scroll reveal;
  // anything added after drops in at its stop instead.
  const seeded = useRef<Set<string> | null>(null);
  if (seeded.current === null) seeded.current = new Set(state.items.map((i) => i.id));
  const seededIds = seeded.current;
  // memoized so the layout effects below don't tear down and re-measure the
  // whole route on every unrelated render while a filter is active
  const items = useMemo(
    () => (tab === 'all' ? state.items : state.items.filter((i) => i.type === tab)),
    [state.items, tab],
  );
  // the set of upload stops changes with membership, not with progress ticks
  const uploadIds = uploads.map((u) => u.id).join(',');
  let lastDay: string | null = null;
  let side = 0;
  const live = state.connection === 'live';

  // a fresh arrival gets a brief glow on its stop
  useEffect(() => {
    if (state.items.length > prevCount.current) {
      const newest = state.items[0];
      if (newest) {
        setArrivedId(newest.id);
        const t = setTimeout(() => setArrivedId(null), 2600);
        prevCount.current = state.items.length;
        return () => clearTimeout(t);
      }
    }
    prevCount.current = state.items.length;
  }, [state.items]);

  // long roads get a way back to the origin
  useEffect(() => {
    const onScroll = () => setShowOrigin(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // reveal stops as they enter the viewport
  useEffect(() => {
    const root = routeRef.current;
    if (!root) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.querySelectorAll('.rt-reveal').forEach((el) => el.classList.add('revealed'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('revealed');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -6% 0px' },
    );
    root.querySelectorAll('.rt-reveal').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items.length, uploads.length, tab]);

  // Height-aware masonry: measure every stop and give each side's column a
  // constant gap, whatever the card heights. A fixed pull-up can't respect
  // both tall images and one-line notes; measuring can.
  useEffect(() => {
    const route = routeRef.current;
    if (!route) return;
    const mq = window.matchMedia('(min-width: 821px)');
    let raf = 0;
    const relayout = () => {
      raf = 0;
      const kids = [...route.children].filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          !el.classList.contains('rt-fill') &&
          !el.classList.contains('rt-packet'),
      );
      if (!mq.matches) {
        for (const el of kids) el.style.marginTop = '';
        return;
      }
      const GAP = 36; // within a column
      const NODE_GAP = 58; // between consecutive nodes on the spine
      let cursor = 0; // bottom of the previous element in the flex flow
      let first = true;
      const col = { left: -GAP, right: -GAP };
      let lastNode = -Infinity;
      let afterOrigin = 0;
      for (const el of kids) {
        const h = el.offsetHeight;
        let top: number;
        if (el.classList.contains('mnd-stop')) {
          const side = el.classList.contains('right') ? 'right' : 'left';
          top = Math.max(col[side] + GAP, lastNode + NODE_GAP - h / 2) + afterOrigin;
          col[side] = top + h;
          lastNode = top + h / 2;
        } else {
          // origin, day chips, terminus span the road: start below both columns
          top = first ? 0 : Math.max(col.left, col.right) + GAP + afterOrigin;
          col.left = top + h;
          col.right = top + h;
          lastNode = -Infinity;
        }
        el.style.marginTop = `${Math.round(top - cursor)}px`;
        cursor = top + h;
        afterOrigin = el.classList.contains('rt-origin') ? 14 : 0;
        first = false;
      }
      // first layout applies instantly; every later one glides (.laid)
      if (!route.classList.contains('laid')) {
        requestAnimationFrame(() => route.classList.add('laid'));
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(relayout);
    };
    schedule();
    const ro = new ResizeObserver(schedule);
    for (const el of route.children) ro.observe(el);
    window.addEventListener('resize', schedule);
    mq.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      mq.removeEventListener('change', schedule);
    };
    // progress ticks change card heights, which the ResizeObserver already
    // sees; only a new set of children needs the observers rebuilt
  }, [items, uploadIds, tab]);

  // the travelled part of the road fills in solid as you scroll
  useEffect(() => {
    const el = routeRef.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = el.getBoundingClientRect();
      const progress = Math.min(
        1,
        Math.max(0, (window.innerHeight * 0.72 - rect.top) / Math.max(1, rect.height)),
      );
      el.style.setProperty('--prog', progress.toFixed(4));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [items.length, tab]);

  return (
    <div className="mnd">
      <MndHeader tab={tab} setTab={setTab} />

      <div className="mnd-route rt2" ref={routeRef}>
        <span className="rt-fill" aria-hidden="true" />
        <span className="rt-packet" aria-hidden="true" />

        <div className="rt-origin rt-reveal">
          <svg width="17" height="17" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path
              d="M6 26 C 6 12, 26 20, 26 6"
              stroke="#2b59d1"
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeDasharray="0.1 6.4"
            />
            <circle cx="6" cy="26" r="3.4" fill="#242424" />
            <circle cx="26" cy="6" r="3.4" fill="#2b59d1" />
          </svg>
          {/* one flex item, or the row gap opens a hole inside the URL */}
          <span className="rt-url">
            {window.location.host}/<b>{name}</b>
          </span>
          <span className={`rt-live${live ? '' : ' off'}`}>
            <u /> {live ? 'LIVE' : 'SYNC'}
          </span>
        </div>

        {uploads.map((u) => (
          <div className="mnd-stop rt-upstop rt-drop" key={u.id}>
            <span className="mnd-node rt-spinner" aria-hidden="true" />
            <div className="mnd-card rt-upcard">
              <div className="rt-upline">
                <b>{u.name}</b>
                <em>
                  {u.status === 'error'
                    ? (u.error ?? 'HELD')
                    : `EN ROUTE · ${Math.round(u.progress * 100)}%`}
                </em>
              </div>
              {u.status === 'error' ? (
                <div className="rt-upacts">
                  <button onClick={() => retryUpload(u.id)}>RETRY</button>
                  <button onClick={() => cancelUpload(u.id)}>DISMISS</button>
                </div>
              ) : (
                <span className="rt-upbar">
                  <i style={{ width: `${Math.round(u.progress * 100)}%` }} />
                </span>
              )}
            </div>
          </div>
        ))}

        {items.map((item, index) => {
          const day = dayLabel(item.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const onRight = side % 2 === 1;
          side += 1;
          return (
            <Fragment key={item.id}>
              {showDay && day !== 'Today' && (
                <div className="mnd-day rt-reveal">
                  <span>
                    <u style={{ background: '#2b59d1' }} /> {day.toUpperCase()}
                  </span>
                </div>
              )}
              <div
                className={`mnd-stop ${seededIds.has(item.id) ? 'rt-reveal' : 'rt-drop'}${onRight ? ' right' : ''}`}
              >
                <span
                  className={`mnd-node rt-node${index === 0 ? ' newest' : ''}`}
                  style={{ '--dot': DOT[item.type] } as React.CSSProperties}
                  aria-hidden="true"
                >
                  <Icon name={NODE_ICON[item.type]} size={11} />
                </span>
                <MonadCard
                  item={item}
                  className={arrivedId === item.id ? 'just-arrived' : ''}
                  onPreview={onPreview}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              </div>
            </Fragment>
          );
        })}

        {items.length > 0 && (
          <div className="rt-end rt-reveal">
            <span className="rt-end-node" aria-hidden="true" />
            <p>END OF THE ROAD</p>
          </div>
        )}
      </div>

      {showOrigin && (
        <button
          className="rt-toorigin"
          aria-label="Back to the origin"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                ? 'auto'
                : 'smooth',
            })
          }
        >
          <span aria-hidden="true">↑</span> <em>ORIGIN</em>
        </button>
      )}
    </div>
  );
}
