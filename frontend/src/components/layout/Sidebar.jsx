import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import clsx from 'clsx';
import { AudioLines, Bell, LogOut, UserRound, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { menuItems } from '../../config/navigation';
import { useAuth } from '../../contexts/AuthContext';
import UnreadBadge from '../notifications/UnreadBadge';
import { isMenuActive } from './navigationActive';

export default function Sidebar() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [pinnedOpen, setPinnedOpen] = useState(() => {
    try {
      return localStorage.getItem('api-monitor-sidebar-open') === 'true';
    } catch {
      return false;
    }
  });
  const expanded = pinnedOpen;
  function togglePin() {
    setPinnedOpen((value) => {
      const next = !value;
      try {
        localStorage.setItem('api-monitor-sidebar-open', String(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }
  const common =
    'flex min-h-11 items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
  return (
    <aside
      aria-label="Sidebar"
      className={clsx(
        'sticky top-0 z-30 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-line bg-panel transition-[width] duration-200 md:flex',
        expanded ? 'w-64' : 'w-[76px]',
      )}
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-[18px] py-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
          <AudioLines size={24} aria-hidden="true" />
        </span>
        {expanded && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold tracking-tight text-ink">API Monitor</p>
            <p className="truncate text-[11px] text-muted">Giám sát API và sự cố</p>
          </div>
        )}
      </div>
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={togglePin}
          title={pinnedOpen ? 'Thu gọn sidebar' : 'Mở rộng sidebar'}
          aria-label={pinnedOpen ? 'Thu gọn sidebar' : 'Mở rộng sidebar'}
          aria-pressed={pinnedOpen}
          className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-muted hover:bg-panel-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
        >
          {pinnedOpen ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}
          {expanded && (
            <span className="whitespace-nowrap text-xs">{pinnedOpen ? 'Thu gọn' : 'Mở rộng'}</span>
          )}
        </button>
      </div>
      <nav
        className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        aria-label="Main navigation"
      >
        {menuItems.map(({ path, label, icon: Icon }) => {
          const active = isMenuActive(path, pathname);
          return (
            <Link
              key={path}
              to={path}
              title={!expanded ? label : undefined}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              className={clsx(
                common,
                active
                  ? 'bg-brand/20 font-semibold text-brand'
                  : 'text-muted hover:bg-panel-hover hover:text-ink',
              )}
            >
              <Icon size={19} className="shrink-0" aria-hidden="true" />
              {expanded && <span className="truncate">{label}</span>}
            </Link>
          );
        })}
        <NavLink
          to="/notifications"
          title={!expanded ? 'Notifications' : undefined}
          aria-label="Notifications"
          className={({ isActive }) =>
            clsx(
              common,
              isActive
                ? 'bg-brand/20 font-semibold text-brand'
                : 'text-muted hover:bg-panel-hover hover:text-ink',
            )
          }
        >
          <span className="relative shrink-0">
            <Bell size={19} aria-hidden="true" />
            {!expanded && <UnreadBadge className="absolute -right-4 -top-3" />}
          </span>
          {expanded && (
            <>
              {' '}
              <span className="truncate">Notifications</span>
              <UnreadBadge className="ml-auto" />
            </>
          )}
        </NavLink>
      </nav>
      <div className="shrink-0 border-t border-line p-3">
        <Link
          to="/account"
          title="Xem hồ sơ người dùng"
          aria-label="Xem hồ sơ người dùng"
          className="mb-2 flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-panel-hover focus-visible:outline-2 focus-visible:outline-brand"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
            <UserRound size={18} />
          </span>
          {expanded && (
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{user?.name ?? 'User'}</p>
              <p className="truncate text-xs text-muted">{user?.email ?? ''}</p>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={logout}
          title="Sign out"
          aria-label="Sign out"
          className={clsx(common, 'w-full text-muted hover:bg-panel-hover hover:text-ink')}
        >
          <LogOut size={19} className="shrink-0" />
          {expanded && <span>Sign out</span>}
        </button>
      </div>
    </aside>
  );
}
