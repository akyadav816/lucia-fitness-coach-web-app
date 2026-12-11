/**
 * Page layouts.
 *
 * - AppShell: the signed-in frame. A sidebar from 960 px, a bottom tab bar on
 *   phones.
 * - Screen: a signed-in page. The title bar and the content share one container
 *   width, so the title always lines up with what is below it.
 * - AuthLayout: sign-in, code and consent. A brand panel beside the form on
 *   wide screens; only the form on phones.
 */
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  Check,
  Crown,
  MessageCircle,
  NotebookText,
  Phone,
  Settings as SettingsIcon,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';

import { useBilling, useCoach } from '../state/hooks';
import { APP_FULL_NAME, APP_NAME, COACH_NAME, PRICE_MONTHLY } from '../theme';
import { IconButton, LuciaAvatar, T } from './ui';

export type Width = 'narrow' | 'normal' | 'wide';

const TABS = [
  { to: '/', label: 'Today', icon: CalendarDays, end: true },
  { to: '/plan', label: 'Plan', icon: NotebookText },
  { to: '/coach', label: COACH_NAME, icon: MessageCircle },
  { to: '/progress', label: 'Progress', icon: BarChart3 },
];

const navClass = ({ isActive }: { isActive: boolean }) => `nav-item${isActive ? ' active' : ''}`;

export function AppShell() {
  const b = useBilling();
  const s = useCoach();
  const name = s.profile?.name ?? '';
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Link to="/" className="brand" aria-label={`${APP_NAME} home`}>
          <LuciaAvatar size={36} />
          <span>
            <T v="title-medium" as="span" style={{ display: 'block' }}>
              {APP_NAME}
            </T>
            <T v="small" as="span" style={{ display: 'block' }}>
              AI coach
            </T>
          </span>
        </Link>
        <nav aria-label="Main" className="stack gap-xs">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={navClass}>
              <Icon size={20} aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        <Link to="/call?kind=daily" className="btn btn-filled btn-block sidebar-call">
          <Phone size={18} aria-hidden />
          <span>Talk to {COACH_NAME}</span>
        </Link>
        <div className="spacer" />
        <nav aria-label="Account" className="stack gap-xs">
          <NavLink to="/subscription" className={navClass}>
            <Crown size={20} aria-hidden />
            {b.isCoach ? `${COACH_NAME} Coach` : `Get ${COACH_NAME} Coach`}
          </NavLink>
          <NavLink to="/settings" className={navClass}>
            <SettingsIcon size={20} aria-hidden />
            Settings
          </NavLink>
        </nav>
        {name && (
          <div className="sidebar-user">
            <span className="initial" aria-hidden>
              {name[0]?.toUpperCase()}
            </span>
            <span className="grow" style={{ minWidth: 0 }}>
              <T v="title-small" as="span" className="ellipsis" style={{ display: 'block' }}>
                {name}
              </T>
              <T v="small" as="span" style={{ display: 'block' }}>
                {b.isCoach ? `${COACH_NAME} Coach` : 'Free plan'}
              </T>
            </span>
          </div>
        )}
      </aside>
      <main className="shell-main" id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Main">
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="nav-pill">
              <Icon size={22} aria-hidden />
            </span>
            {label === COACH_NAME ? 'Coach' : label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** Go back within the app, or to `fallback` when the page was opened directly. */
export function useGoBack(fallback = '/') {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_FULL_NAME;
  }, [title]);
}

/** Page title bar. `back`: a back arrow (to the previous page, or `fallback`).
 * `settings`: a settings button on phones (the sidebar has it on wide screens). */
export function TopBar({
  title,
  subtitle,
  back,
  fallback = '/',
  settings,
  right,
  width = 'normal',
  docTitle,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  fallback?: string;
  settings?: boolean;
  right?: ReactNode;
  width?: Width;
  /** Browser tab title when it differs from `title`. */
  docTitle?: string;
}) {
  const goBack = useGoBack(fallback);
  useTitle(docTitle ?? title);
  return (
    <header className="topbar">
      <div className={`topbar-inner w-${width}`}>
        {back && <IconButton icon={ArrowLeft} label="Back" onClick={goBack} className="back" />}
        <div className="grow" style={{ minWidth: 0 }}>
          <T v="title" as="h1" className="topbar-title">
            {title}
          </T>
          {subtitle && (
            <T v="small" className="topbar-subtitle">
              {subtitle}
            </T>
          )}
        </div>
        {right && <div className="topbar-actions">{right}</div>}
        {settings && <IconButton icon={SettingsIcon} label="Settings" to="/settings" className="settings-link" />}
      </div>
    </header>
  );
}

/** A signed-in page: title bar and content in the same container. */
export function Screen({
  children,
  width = 'normal',
  className,
  ...bar
}: Omit<Parameters<typeof TopBar>[0], 'width'> & { children: ReactNode; width?: Width; className?: string }) {
  return (
    <>
      <TopBar {...bar} width={width} />
      <div className={`page w-${width}${className ? ` ${className}` : ''}`}>{children}</div>
    </>
  );
}

const AUTH_POINTS = [
  'A daily check-in call in Hindi, English or Hinglish',
  'Meals from home food, fasting days included',
  'Guided home workouts that grow with you',
];

/** Sign-in, code and consent: the form beside a brand panel on wide screens. */
export function AuthLayout({
  title,
  subtitle,
  back,
  fallback = '/welcome',
  wide,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  back?: boolean;
  fallback?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const goBack = useGoBack(fallback);
  useTitle(title);
  return (
    <div className="auth">
      <aside className="auth-panel" aria-hidden>
        <Link to="/welcome" className="brand-inline light" tabIndex={-1}>
          <LuciaAvatar size={40} ring />
          <T v="title" as="span">
            {APP_NAME}
          </T>
        </Link>
        <div>
          <T v="headline" as="p" style={{ maxWidth: 420 }}>
            Your AI health and fitness coach, now in your browser.
          </T>
          <ul className="auth-points">
            {AUTH_POINTS.map((p) => (
              <li key={p}>
                <Check size={18} aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <T v="small" color="rgba(255,255,255,0.8)">
          Free to start. {COACH_NAME} Coach is ₹{PRICE_MONTHLY}/month after a 7-day free trial.
        </T>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-top">
          {back ? (
            <IconButton icon={ArrowLeft} label="Back" onClick={goBack} className="back" />
          ) : (
            <Link to="/welcome" className="brand-inline auth-mobile-brand">
              <LuciaAvatar size={32} />
              <T v="title-medium" as="span">
                {APP_NAME}
              </T>
            </Link>
          )}
        </div>
        <div className={`auth-form${wide ? ' wide' : ''}`}>
          <T v="headline-small" as="h1">
            {title}
          </T>
          {subtitle && (
            <T v="body-medium" muted className="mt-xs" as="div">
              {subtitle}
            </T>
          )}
          <div className="mt-xl">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Scroll to the top on every page change. */
export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
