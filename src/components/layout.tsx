/**
 * The signed-in layout: a sidebar on wide screens, a bottom tab bar on phones,
 * and the top bar each page renders with its title.
 */
import {
  BarChart3,
  CalendarDays,
  ArrowLeft,
  Crown,
  MessageCircle,
  NotebookText,
  Settings as SettingsIcon,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';

import { useBilling } from '../state/hooks';
import { APP_FULL_NAME, APP_NAME, APP_TAGLINE, COACH_NAME } from '../theme';
import { IconButton, LuciaAvatar, T } from './ui';

const TABS = [
  { to: '/', label: 'Today', icon: CalendarDays, end: true },
  { to: '/plan', label: 'Plan', icon: NotebookText },
  { to: '/coach', label: 'Coach', icon: MessageCircle },
  { to: '/progress', label: 'Progress', icon: BarChart3 },
];

export function AppShell() {
  const b = useBilling();
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <LuciaAvatar size={40} />
          <div>
            <T v="title-medium">{APP_NAME}</T>
            <T v="small">{APP_TAGLINE}</T>
          </div>
        </div>
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            <Icon size={22} aria-hidden />
            {label === 'Coach' ? COACH_NAME : label}
          </NavLink>
        ))}
        <div className="spacer" />
        <NavLink to="/subscription" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
          <Crown size={22} aria-hidden />
          {b.isCoach ? `${COACH_NAME} Coach` : `Get ${COACH_NAME} Coach`}
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
          <SettingsIcon size={22} aria-hidden />
          Settings
        </NavLink>
      </nav>
      <main className="shell-main" id="main">
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Main">
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="nav-pill">
              <Icon size={22} aria-hidden />
            </span>
            {label}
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

/** Page title bar. `back`: show a back arrow (to the previous page, or `fallback`). */
export function TopBar({
  title,
  back,
  fallback = '/',
  settings,
  right,
}: {
  title: string;
  back?: boolean;
  fallback?: string;
  settings?: boolean;
  right?: ReactNode;
}) {
  const goBack = useGoBack(fallback);
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_FULL_NAME;
  }, [title]);
  return (
    <header className="topbar">
      {back && <IconButton icon={ArrowLeft} label="Back" onClick={goBack} className="back" />}
      <T v="title" as="h1">
        {title}
      </T>
      {right}
      {settings && <IconButton icon={SettingsIcon} label="Settings" to="/settings" className="settings-link" />}
    </header>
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
