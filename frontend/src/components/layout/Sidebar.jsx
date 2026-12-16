import { NavLink } from "react-router";
import clsx from "clsx";
import { AudioLines, Bell, LogOut, UserRound } from "lucide-react";
import { menuItems } from "../../config/navigation";
import { useAuth } from "../../contexts/AuthContext";
import UnreadBadge from "../notifications/UnreadBadge";

export default function Sidebar() {
  const { user, logout } = useAuth();
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-panel md:flex">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-5"><span className="flex size-10 items-center justify-center rounded-xl bg-brand/15 text-brand"><AudioLines size={24} aria-hidden="true"/></span><div><p className="text-lg font-bold tracking-tight text-ink">API Monitor</p><p className="mt-0.5 text-[11px] text-muted">Giám sát API và sự cố</p></div></div>
      <nav className="mt-6 min-h-0 flex-1 space-y-1 overflow-y-auto px-4" aria-label="Main navigation">
        {menuItems.map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end={path === "/"} className={({ isActive }) => clsx("flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors", "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand", isActive ? "bg-brand/20 font-semibold text-brand" : "text-muted hover:bg-panel-hover hover:text-ink")}><Icon size={18} aria-hidden="true"/>{label}</NavLink>)}
        <NavLink to="/notifications" className={({ isActive }) => clsx("flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand", isActive ? "bg-brand/20 font-semibold text-brand" : "text-muted hover:bg-panel-hover hover:text-ink")}><Bell size={18} aria-hidden="true"/> Notifications <UnreadBadge className="ml-auto"/></NavLink>
      </nav>
      <div className="shrink-0 border-t border-line p-4"><div className="mb-3 flex min-w-0 items-center gap-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"><UserRound size={18} aria-hidden="true"/></div><div className="min-w-0"><p className="truncate text-sm font-medium text-ink">{user?.name ?? "User"}</p><p className="truncate text-xs text-muted">{user?.email ?? ""}</p></div></div><button type="button" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted transition hover:bg-panel-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"><LogOut size={16} aria-hidden="true"/> Sign out</button></div>
    </aside>
  );
}
