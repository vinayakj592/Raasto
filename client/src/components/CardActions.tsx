import { Icon } from './Icon.js';

/** The card overlay's small icon actions. */

export function ActionButton({
  icon,
  label,
  onClick,
}: {
  icon: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className="icon-btn card-action" onClick={onClick} title={label} aria-label={label}>
      <Icon name={icon} size={16} />
    </button>
  );
}

export function ActionLink({
  icon,
  label,
  href,
  download,
}: {
  icon: string;
  label: string;
  href: string;
  download?: boolean;
}) {
  return (
    <a
      className="icon-btn card-action"
      href={href}
      title={label}
      aria-label={label}
      {...(download ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
    >
      <Icon name={icon} size={16} />
    </a>
  );
}
