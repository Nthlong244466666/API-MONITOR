import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Plus, Search, X } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createMonitorApi, monitorDetailPath } from '../services/monitorApi';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import MonitorForm from '../components/monitors/MonitorForm';
import MonitorStatusBadge from '../components/monitors/MonitorStatusBadge';
import { getPageCache, putPageCache } from '../lib/pageCache';

const button =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:opacity-40';
const field =
  'min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand/60';
const stamp = (v) => (v ? new Date(v).toLocaleString('vi-VN') : '—');
const statusLabels = { UP: 'Hoạt động', DOWN: 'Gián đoạn', UNKNOWN: 'Chưa xác định', DISABLED: 'Đã tắt' };
const getState = (m) => (m.isEnabled ? m.status : 'DISABLED');
const newestCheck = (m) => (m.latestCheck?.checkedAt ? new Date(m.latestCheck.checkedAt).getTime() : 0);
const sortMonitors = (list, sort) =>
  [...list].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name, 'vi');
    if (sort === 'latest') return newestCheck(b) - newestCheck(a) || a.name.localeCompare(b.name, 'vi');
    if (sort === 'status') {
      const rank = { DOWN: 0, UNKNOWN: 1, UP: 2, DISABLED: 3 };
      return (rank[getState(a)] ?? 4) - (rank[getState(b)] ?? 4) || a.name.localeCompare(b.name, 'vi');
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

export default function Monitors() {
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createMonitorApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [projectNames, setProjectNames] = useState(
    () => getPageCache(cacheUser, 'monitors:projectNames') ?? {},
  );
  const [items, setItems] = useState(() => getPageCache(cacheUser, 'monitors:list') ?? []);
  const [loaded, setLoaded] = useState(() => getPageCache(cacheUser, 'monitors:list') !== null);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [projectId, setProjectId] = useState('ALL');
  const [sort, setSort] = useState('status');
  const [search, setSearch] = useState('');
  const [revision, setRevision] = useState(0);
  const [busyIds, setBusyIds] = useState([]);
  const pendingIds = useRef(new Set());
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const handler = (e) => {
      if (e.detail?.mode === 'monitors') refresh();
    };
    window.addEventListener('api-monitor:ai-updated', handler);
    return () => window.removeEventListener('api-monitor:ai-updated', handler);
  }, [refresh]);

  useEffect(() => {
    let active = true;
    api
      .list()
      .then((data) => {
        if (!active) return;
        setItems((previous) => {
          const fetched = Array.isArray(data) ? data : [];
          const currentById = new Map(previous.map((m) => [m.id, m]));
          const next = fetched.map((m) => (pendingIds.current.has(m.id) ? (currentById.get(m.id) ?? m) : m));
          putPageCache(cacheUser, 'monitors:list', next);
          return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
        });
        setError('');
      })
      .catch((e) => {
        if (active) setError(e?.message ?? 'Không cập nhật được danh sách Monitor.');
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [api, revision, cacheUser]);

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  // Resolve project names from the canonical workspace/project endpoints as well.
  // Older monitor API responses may only include request.projectId.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const workspaces = await workspaceApi.list();
        const projectLists = await Promise.allSettled(
          (Array.isArray(workspaces) ? workspaces : []).map((workspace) => projectApi.list(workspace.id)),
        );
        if (!active) return;
        const byId = {};
        for (const entry of projectLists) {
          if (entry.status !== 'fulfilled') continue;
          for (const project of Array.isArray(entry.value) ? entry.value : []) {
            if (project.id && project.name) byId[project.id] = project.name;
          }
        }
        setProjectNames(byId);
        putPageCache(cacheUser, 'monitors:projectNames', byId);
      } catch {
        // Keep the monitor list usable even if project lookup is unavailable.
      }
    })();
    return () => {
      active = false;
    };
  }, [workspaceApi, projectApi]);

  const projectName = (m) => m.request?.project?.name || projectNames[m.request?.projectId] || '';
  const counts = { UP: 0, DOWN: 0, UNKNOWN: 0, DISABLED: 0 };
  for (const m of items) counts[getState(m)] = (counts[getState(m)] ?? 0) + 1;
  const projects = useMemo(() => {
    const map = new Map();
    for (const m of items) {
      if (m.request?.projectId)
        map.set(m.request.projectId, projectName(m) || `Project · ${m.request.projectId.slice(0, 8)}`);
    }
    return [...map].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [items, projectNames]);
  const shown = sortMonitors(
    items.filter((m) => {
      const q = search.trim().toLocaleLowerCase('vi');
      return (
        (filter === 'ALL' || getState(m) === filter) &&
        (projectId === 'ALL' || m.request?.projectId === projectId) &&
        (!q || `${m.name} ${m.request?.name ?? ''} ${projectName(m)}`.toLocaleLowerCase('vi').includes(q))
      );
    }),
    sort,
  );

  async function create(payload) {
    await api.create(payload);
    setFormOpen(false);
    refresh();
  }
  async function toggle(m) {
    if (pendingIds.current.has(m.id)) return;
    pendingIds.current.add(m.id);
    setBusyIds((prev) => [...prev, m.id]);
    setError('');
    try {
      const updated = await api.update(m.id, { isEnabled: !m.isEnabled });
      setItems((prev) =>
        prev.map((old) => (old.id === m.id ? { ...old, ...updated, latestCheck: old.latestCheck } : old)),
      );
      refresh();
    } catch (e) {
      setError(e?.message ?? `Không thay đổi được Monitor ${m.name}.`);
    } finally {
      pendingIds.current.delete(m.id);
      setBusyIds((prev) => prev.filter((id) => id !== m.id));
    }
  }
  const hasFilters = search || filter !== 'ALL' || projectId !== 'ALL' || sort !== 'status';

  return (
    <>
      <PageHeader title="Monitors" />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-ink">Giám sát API tự động</h2>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
            onClick={() => setFormOpen(true)}
          >
            <Plus size={16} /> Tạo Monitor
          </button>
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ['UP', 'text-up'],
            ['DOWN', 'text-down'],
            ['UNKNOWN', 'text-muted'],
            ['DISABLED', 'text-muted'],
          ].map(([key, color]) => (
            <div key={key} className="rounded-xl border border-line bg-panel p-4">
              <p className="text-xs text-muted">{statusLabels[key]}</p>
              <p className={`mt-2 text-2xl font-bold ${color}`}>{counts[key]}</p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1 text-xs text-muted xl:col-span-1">
            Tìm kiếm
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-brand/60">
              <Search size={16} className="shrink-0" />
              <input
                aria-label="Tìm Monitor"
                className="min-w-0 w-full bg-transparent py-2.5 text-sm text-ink outline-none"
                placeholder="Tên Monitor hoặc Request..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearch('')}>
                  <X size={15} />
                </button>
              )}
            </div>
          </label>
          <label className="space-y-1 text-xs text-muted">
            Trạng thái
            <select className={`w-full ${field}`} value={filter} onChange={(e) => setFilter(e.target.value)}>
              {[['ALL', 'Tất cả trạng thái'], ...Object.entries(statusLabels)].map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">
            Project
            <select
              className={`w-full ${field}`}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="ALL">Tất cả Project</option>
              {projects.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">
            Sắp xếp
            <select className={`w-full ${field}`} value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="status">Ưu tiên gián đoạn</option>
              <option value="latest">Kiểm tra gần nhất</option>
              <option value="name">Tên A–Z</option>
              <option value="created">Mới tạo</option>
            </select>
          </label>
        </div>
        {hasFilters && (
          <div>
            <button
              type="button"
              className={button}
              onClick={() => {
                setSearch('');
                setFilter('ALL');
                setProjectId('ALL');
                setSort('status');
              }}
            >
              <X size={14} /> Xóa bộ lọc
            </button>
          </div>
        )}
        {!loaded ? (
          <p role="status" className="rounded-xl border border-line p-7 text-sm text-muted">
            Đang tải danh sách Monitor...
          </p>
        ) : shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
            {items.length
              ? 'Không có Monitor phù hợp bộ lọc.'
              : 'Chưa có Monitor nào. Nhấn Tạo Monitor để bắt đầu.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[930px] text-left text-sm">
              <thead className="bg-panel text-xs text-muted">
                <tr>
                  <th className="px-4 py-3">Monitor / Project</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Kiểm tra gần nhất</th>
                  <th className="px-4 py-3">Chu kỳ</th>
                  <th className="px-4 py-3">Lần tới</th>
                  <th className="px-4 py-3">Giám sát</th>
                  <th className="px-4 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id} className="border-t border-line transition-colors hover:bg-panel-hover">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{m.name}</p>
                      <p className="text-xs text-muted">
                        {projectName(m) || 'Project'} · {m.request?.method ?? ''} ·{' '}
                        {m.request?.name ?? 'Request'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <MonitorStatusBadge status={m.status} enabled={m.isEnabled} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <p
                        className={
                          m.latestCheck ? (m.latestCheck.isSuccess ? 'text-up' : 'text-down') : 'text-muted'
                        }
                      >
                        {!m.latestCheck
                          ? 'Chưa kiểm tra'
                          : m.latestCheck.isSuccess
                            ? 'Thành công'
                            : 'Thất bại'}
                        {m.latestCheck?.responseTimeMs != null ? ` · ${m.latestCheck.responseTimeMs} ms` : ''}
                      </p>
                      <p className="text-xs text-muted">{stamp(m.latestCheck?.checkedAt)}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{m.intervalSeconds} giây</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{stamp(m.nextCheckAt)}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={m.isEnabled}
                        aria-label={`${m.isEnabled ? 'Tắt' : 'Bật'} giám sát ${m.name}`}
                        disabled={busyIds.includes(m.id)}
                        onClick={() => toggle(m)}
                        className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${m.isEnabled ? 'bg-brand' : 'bg-surface border border-line'}`}
                      >
                        <span
                          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${m.isEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link className="font-semibold text-brand hover:underline" to={monitorDetailPath(m.id)}>
                        Chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {formOpen && <MonitorForm apiFetch={apiFetch} onClose={() => setFormOpen(false)} onSave={create} />}
    </>
  );
}
