/**
 * Shared building blocks so every page looks like the same app (and like the
 * Android app): text styles, cards, buttons, Lucia's avatar, progress rings,
 * section headers, icon badges, tinted info cards, rows, chips and switches.
 * Styles live in styles/app.css.
 */
import { ChevronRight, Check, type LucideIcon } from 'lucide-react';
import type { CSSProperties, ElementType, ReactNode } from 'react';
import { Link } from 'react-router';

import { COACH_NAME } from '../theme';

export type IconType = LucideIcon;

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant =
  | 'display'
  | 'headline-large'
  | 'headline'
  | 'headline-small'
  | 'title'
  | 'title-medium'
  | 'title-small'
  | 'body'
  | 'body-medium'
  | 'small'
  | 'label'
  | 'label-medium';

/** Text in the theme's type scale. `muted` uses the secondary text colour. */
export function T({
  v = 'body',
  as,
  muted,
  center,
  color,
  className,
  style,
  children,
  id,
  role,
  'aria-hidden': ariaHidden,
}: {
  role?: string;
  'aria-hidden'?: boolean;
  v?: Variant;
  as?: ElementType;
  muted?: boolean;
  center?: boolean;
  color?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  id?: string;
}) {
  const Tag = as ?? 'p';
  return (
    <Tag
      id={id}
      role={role}
      aria-hidden={ariaHidden}
      className={cx('t', `t-${v}`, muted && 'muted', center && 'center', className)}
      style={color ? { color, ...style } : style}
    >
      {children}
    </Tag>
  );
}

export function Card({
  children,
  onClick,
  to,
  className,
  style,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  to?: string;
  className?: string;
  style?: CSSProperties;
  label?: string;
}) {
  if (to)
    return (
      <Link to={to} className={cx('card', className)} style={style} aria-label={label}>
        {children}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cx('card', className)} style={style} aria-label={label}>
        {children}
      </button>
    );
  return (
    <div className={cx('card', className)} style={style}>
      {children}
    </div>
  );
}

type ButtonKind = 'filled' | 'tonal' | 'outlined' | 'text' | 'white' | 'danger';

export function Button({
  label,
  onClick,
  kind = 'filled',
  icon: Icon,
  disabled,
  busy,
  compact,
  block,
  className,
  style,
  type = 'button',
  to,
}: {
  label: string;
  onClick?: () => void;
  kind?: ButtonKind;
  icon?: IconType;
  disabled?: boolean;
  busy?: boolean;
  compact?: boolean;
  block?: boolean;
  className?: string;
  style?: CSSProperties;
  type?: 'button' | 'submit';
  to?: string;
}) {
  const cls = cx('btn', `btn-${kind}`, compact && 'btn-compact', block && 'btn-block', className);
  const inner = busy ? (
    <>
      <span className="spinner small" aria-hidden />
      <span className="sr-only">{label}</span>
    </>
  ) : (
    <>
      {Icon && <Icon size={20} aria-hidden />}
      <span>{label}</span>
    </>
  );
  if (to && !disabled)
    return (
      <Link to={to} className={cls} style={style}>
        {inner}
      </Link>
    );
  return (
    <button
      type={type}
      className={cls}
      style={style}
      onClick={disabled || busy ? undefined : onClick}
      disabled={disabled || (!onClick && type !== 'submit')}
      aria-busy={busy || undefined}
    >
      {inner}
    </button>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  className,
  to,
  size = 24,
}: {
  icon: IconType;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  to?: string;
  size?: number;
}) {
  if (to)
    return (
      <Link to={to} className={cx('icon-button', className)} aria-label={label} title={label}>
        <Icon size={size} aria-hidden />
      </Link>
    );
  return (
    <button type="button" className={cx('icon-button', className)} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      <Icon size={size} aria-hidden />
    </button>
  );
}

/** Lucia's avatar: the brand gradient with a bold "L". */
export function LuciaAvatar({ size = 40, glow, ring }: { size?: number; glow?: boolean; ring?: boolean }) {
  return (
    <span
      className={cx('avatar', glow && 'glow', ring && 'ring')}
      style={{ width: size, height: size, fontSize: size * 0.46, ['--size' as string]: `${size}px` }}
      aria-hidden
    >
      {COACH_NAME[0]}
    </span>
  );
}

/** A circular progress ring with content in the middle. */
export function ProgressRing({
  value,
  size = 96,
  stroke = 10,
  color = 'var(--primary)',
  track = 'var(--primary-container)',
  children,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value || 0));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {v > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${len} ${len}`}
            strokeDashoffset={len * (1 - v)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <div className="ring-body" aria-hidden>
        {children}
      </div>
    </div>
  );
}

/** Section title with an optional action on the right. */
export function SectionHeader({ title, subtitle, action, id }: { title: string; subtitle?: string; action?: ReactNode; id?: string }) {
  return (
    <div className="section-header">
      <div className="grow">
        <T v="title-medium" as="h2" id={id}>
          {title}
        </T>
        {subtitle && <T v="small">{subtitle}</T>}
      </div>
      {action}
    </div>
  );
}

/** An icon in a softly tinted rounded square. */
export function IconBadge({
  icon: Icon,
  size = 44,
  color,
  background,
}: {
  icon: IconType;
  size?: number;
  color?: string;
  background?: string;
}) {
  return (
    <span className="icon-badge" style={{ width: size, height: size, borderRadius: size * 0.32, background, color }} aria-hidden>
      <Icon size={size * 0.52} />
    </span>
  );
}

/** brand: peach; calm: sky blue (fasting, info); neutral: plan notes; warn: billing and safety. */
export type Tone = 'brand' | 'calm' | 'neutral' | 'warn';

/** Tinted message card: icon, title, text, optional click. */
export function InfoCard({
  icon: Icon,
  title,
  text,
  tone = 'brand',
  onClick,
  to,
  className,
  role,
}: {
  icon: IconType;
  title: string;
  text?: string;
  tone?: Tone;
  onClick?: () => void;
  to?: string;
  className?: string;
  role?: string;
}) {
  const body = (
    <div className="info-card">
      <Icon size={22} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
      <div className="grow">
        <T v="title-small">{title}</T>
        {text && (
          <T v="body-medium" className="mt-xs">
            {text}
          </T>
        )}
      </div>
      {(onClick || to) && <ChevronRight size={22} aria-hidden style={{ flexShrink: 0 }} />}
    </div>
  );
  const card = (
    <Card className={cx(`tone-${tone}`, className)} onClick={onClick} to={to}>
      {body}
    </Card>
  );
  return role ? <div role={role}>{card}</div> : card;
}

/** A settings-style row. Clickable when `onClick` or `to` is given. */
export function Row({
  icon: Icon,
  title,
  subtitle,
  right,
  onClick,
  to,
  danger,
}: {
  icon?: IconType;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onClick?: () => void;
  to?: string;
  danger?: boolean;
}) {
  const content = (
    <>
      {Icon && (
        <span className="row-icon" aria-hidden>
          <Icon size={22} />
        </span>
      )}
      <span className="grow">
        <T v="body" as="span" className="row-title" style={{ display: 'block' }}>
          {title}
        </T>
        {subtitle && (
          <T v="small" as="span" style={{ display: 'block' }}>
            {subtitle}
          </T>
        )}
      </span>
      {right}
      {(onClick || to) && !right && <ChevronRight size={20} className="muted" aria-hidden />}
    </>
  );
  const cls = cx('row', danger && 'danger');
  if (to)
    return (
      <Link to={to} className={cls} style={{ textDecoration: 'none' }}>
        {content}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick}>
        {content}
      </button>
    );
  return <div className={cls}>{content}</div>;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  return <hr className="divider" style={{ marginLeft: inset }} />;
}

/** A small rounded label on the brand gradient. */
export function Pill({ text }: { text: string }) {
  return <span className="pill">{text}</span>;
}

/** A segmented control (e.g. cm / ft·in, Light / Dark / Auto). */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={o.key === value} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A rounded chip that can be toggled. */
export function Chip({ label, selected, onClick, icon: Icon }: { label: string; selected: boolean; onClick: () => void; icon?: IconType }) {
  const Shown = selected ? Check : Icon;
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onClick}>
      {Shown && <Shown size={16} aria-hidden />}
      {label}
    </button>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="track">
        <span className="thumb" />
      </span>
    </span>
  );
}

export function Loading({ full }: { full?: boolean }) {
  return (
    <div className={cx('loading', full && 'full')} role="status" aria-label="Loading">
      <span className="spinner" />
    </div>
  );
}

/** Page container with the standard padding and width. */
export function Page({ children, wide, narrow, className }: { children: ReactNode; wide?: boolean; narrow?: boolean; className?: string }) {
  return <div className={cx('page', wide ? 'w-wide' : narrow ? 'w-narrow' : 'w-normal', className)}>{children}</div>;
}
