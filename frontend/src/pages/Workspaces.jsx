import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { FolderKanban, Plus, Pencil, Trash2, X, ArrowRight, Layers3, Check, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import PageHeader from '../components/layout/PageHeader';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { getPageCache, putPageCache } from '../lib/pageCache';

const MAX_WORKSPACES = 20;
const inputClass =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-brand disabled:opacity-50';
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-50';
const primaryButtonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50';

export default function Workspaces() {
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const { workspaceApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [workspaces, setWorkspaces] = useState(() => getPageCache(cacheUser, 'workspaces:list') ?? []);
  const [selectedId, setSelectedId] = useState(
    () => getPageCache(cacheUser, 'workspaces:list')?.[0]?.id ?? '',
  );
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [loading, setLoading] = useState(() => !getPageCache(cacheUser, 'workspaces:list'));
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const requestRef = useRef(0);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [dialogError, setDialogError] = useState(null);

  const selected = workspaces.find((item) => item.id === selectedId);
  const filteredWorkspaces = workspaces
    .filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => {
      if (sort === 'nameAsc') return a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id);
      if (sort === 'nameDesc') return b.name.localeCompare(a.name, 'vi') || a.id.localeCompare(b.id);
      const ax = new Date(a.createdAt ?? 0).getTime(),
        bx = new Date(b.createdAt ?? 0).getTime();
      return (sort === 'oldest' ? ax - bx : bx - ax) || a.id.localeCompare(b.id);
    });
  const clearMessages = useCallback(() => {
    setError(null);
    setNotice('');
  }, []);

  useEffect(() => {
    let active = true;
    const requestId = ++requestRef.current;
    workspaceApi
      .list()
      .then((items) => {
        if (!active || requestId !== requestRef.current) return;
        setWorkspaces(items);
        putPageCache(cacheUser, 'workspaces:list', items);
        setSelectedId((current) =>
          items.some((item) => item.id === current) ? current : (items[0]?.id ?? ''),
        );
      })
      .catch((err) => {
        if (active && requestId === requestRef.current) setError(err);
      })
      .finally(() => {
        if (active && requestId === requestRef.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceApi, reload, cacheUser]);

  function refresh() {
    if (busyRef.current || loading) return;
    clearMessages();
    if (!workspaces.length) setLoading(true);
    setReload((value) => value + 1);
  }

  function changeWorkspace(workspaceId) {
    setSelectedId(workspaceId);
    setEditing(false);
    setName('');
    clearMessages();
  }

  function startCreate() {
    if (busyRef.current || workspaces.length >= MAX_WORKSPACES) return;
    setEditing(false);
    setName('');
    clearMessages();
    setFormOpen(true);
  }

  function startEdit() {
    if (!selected || busyRef.current) return;
    setEditing(true);
    setName(selected.name);
    setFormOpen(true);
    clearMessages();
  }

  function cancelEdit() {
    setFormOpen(false);
    setEditing(false);
    setName('');
  }

  async function submit(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (busyRef.current || trimmed.length < 2 || trimmed.length > 150) return;
    if (!editing && workspaces.length >= MAX_WORKSPACES) return;
    if (editing && !selected) return;

    const workspaceId = selectedId;
    busyRef.current = true;
    setBusy(true);
    clearMessages();
    try {
      if (editing) {
        const updated = await workspaceApi.update(workspaceId, trimmed);
        ++requestRef.current;
        setWorkspaces((previous) => {
          const next = previous.map((item) => (item.id === workspaceId ? { ...item, ...updated } : item));
          putPageCache(cacheUser, 'workspaces:list', next);
          return next;
        });
        setNotice('Đã cập nhật Workspace.');
      } else {
        const created = await workspaceApi.create(trimmed);
        ++requestRef.current;
        setWorkspaces((previous) => {
          const next = [created, ...previous.filter((item) => item.id !== created.id)];
          putPageCache(cacheUser, 'workspaces:list', next);
          return next;
        });
        setSelectedId(created.id);
        setNotice('Đã tạo Workspace.');
      }
      cancelEdit();
      setReload((value) => value + 1);
    } catch (err) {
      setError(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function confirmDelete(confirmName) {
    if (!deleteTarget || busyRef.current) return;
    const target = deleteTarget;
    busyRef.current = true;
    setBusy(true);
    setDialogError(null);
    clearMessages();
    try {
      await workspaceApi.remove(target.id, confirmName);
      ++requestRef.current;
      const remaining = workspaces.filter((item) => item.id !== target.id);
      setWorkspaces(remaining);
      putPageCache(cacheUser, 'workspaces:list', remaining);
      if (selectedId === target.id) setSelectedId(remaining[0]?.id ?? '');
      setDeleteTarget(null);
      cancelEdit();
      setNotice('Đã xóa Workspace.');
      setReload((value) => value + 1);
    } catch (err) {
      setDialogError(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Workspaces" description="Quản lý không gian làm việc và các dự án API" />
      <div className="space-y-5">
        {error && (
          <div role="alert" className="rounded-xl border border-down/40 bg-down/10 p-4 text-sm text-down">
            {error.message || 'Không thể tải Workspaces.'}
          </div>
        )}
        {notice && (
          <p role="status" className="text-sm text-up">
            {notice}
          </p>
        )}

        <section
          className="relative overflow-hidden rounded-2xl border border-brand/25 bg-gradient-to-r from-[#332044]/90 via-[#201834]/90 to-panel p-5 shadow-lg shadow-black/10 sm:p-6"
          aria-label="Tổng quan Workspaces"
        >
          <div className="pointer-events-none absolute -right-10 -top-24 size-72 rounded-full bg-fuchsia-600/10 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="rounded-xl border border-brand/30 bg-brand/15 p-3 text-brand">
                <Layers3 size={24} />
              </span>
              <div>
                <h2 className="text-xl font-semibold text-ink">Không gian làm việc</h2>
                <p className="mt-1 text-sm text-muted">
                  {loading ? 'Đang tải...' : `${workspaces.length} / ${MAX_WORKSPACES} Workspaces`}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={startCreate}
                disabled={loading || busy || workspaces.length >= MAX_WORKSPACES}
                className={primaryButtonClass}
              >
                <Plus size={16} /> Tạo Workspace
              </button>
            </div>
          </div>
        </section>

        <section
          className="rounded-2xl border border-line bg-panel/70 p-4 sm:p-5"
          aria-label="Danh sách Workspaces"
        >
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-semibold text-ink">Workspaces của bạn</h3>
              <p className="mt-1 text-xs text-muted">Chọn một Workspace để xem dự án và quản lý.</p>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              Sắp xếp
              <select
                aria-label="Sắp xếp Workspaces"
                className="rounded-xl border border-line bg-surface/80 px-3 py-2 text-sm text-ink"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="newest">Mới tạo</option>
                <option value="oldest">Cũ nhất</option>
                <option value="nameAsc">Tên A–Z</option>
                <option value="nameDesc">Tên Z–A</option>
              </select>
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-line bg-surface/80 px-3 py-2 focus-within:border-brand sm:w-64">
              <Search size={17} className="text-muted" />
              <span className="sr-only">Tìm Workspace</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm Workspace..."
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
              />
            </label>
          </div>
          {loading ? (
            <div role="status" className="py-12 text-center text-sm text-muted">
              Đang tải Workspaces...
            </div>
          ) : workspaces.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line p-10 text-center">
              <FolderKanban size={32} className="mx-auto mb-3 text-brand" />
              <p className="font-medium text-ink">Chưa có Workspace</p>
              <p className="mt-1 text-sm text-muted">Tạo Workspace đầu tiên để quản lý API.</p>
              <button type="button" onClick={startCreate} className={`${primaryButtonClass} mt-4`}>
                <Plus size={16} /> Tạo Workspace
              </button>
            </div>
          ) : filteredWorkspaces.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">Không có Workspace phù hợp với từ khóa.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredWorkspaces.map((item, index) => {
                const active = item.id === selectedId;
                return (
                  <article
                    key={item.id}
                    className={`group min-w-0 rounded-xl border p-4 transition duration-200 hover:-translate-y-0.5 hover:border-brand/50 ${active ? 'border-brand/60 bg-gradient-to-br from-brand/20 via-[#241B3D] to-panel shadow-lg shadow-brand/10' : index % 2 === 0 ? 'border-line bg-gradient-to-br from-[#27203B]/90 to-surface' : 'border-line bg-gradient-to-br from-[#1E2642]/90 to-surface'}`}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => changeWorkspace(item.id)}
                      disabled={busy}
                      className="block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex size-10 items-center justify-center rounded-xl bg-brand/15 text-brand">
                          <FolderKanban size={20} />
                        </span>
                        {active && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-brand">
                            <Check size={14} /> Đã chọn
                          </span>
                        )}
                      </div>
                      <h4 className="mt-4 truncate text-base font-semibold text-ink" title={item.name}>
                        {item.name}
                      </h4>
                      <p className="mt-1 text-xs text-muted">{item._count?.projects ?? 0} dự án</p>
                    </button>
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/80 pt-3">
                      <Link
                        to={`/workspaces/${encodeURIComponent(item.id)}/projects`}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:text-ink"
                      >
                        Mở dự án <ArrowRight size={15} />
                      </Link>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            changeWorkspace(item.id);
                            setEditing(true);
                            setName(item.name);
                            setFormOpen(true);
                          }}
                          disabled={busy}
                          aria-label={`Đổi tên ${item.name}`}
                          className="rounded-lg p-2 text-muted hover:bg-brand/10 hover:text-ink"
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            changeWorkspace(item.id);
                            setDialogError(null);
                            setDeleteTarget(item);
                          }}
                          disabled={busy || workspaces.length <= 1}
                          aria-label={`Xóa ${item.name}`}
                          className="rounded-lg p-2 text-muted hover:bg-down/10 hover:text-down disabled:opacity-35"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {selected && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-brand/20 bg-gradient-to-r from-[#291B43]/90 to-[#181B32] p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-brand/15 p-3 text-brand">
                <FolderKanban size={20} />
              </span>
              <div>
                <h3 className="font-semibold text-ink">Dự án trong {selected.name}</h3>
                <p className="mt-1 text-xs text-muted">{selected._count?.projects ?? 0} dự án</p>
              </div>
            </div>
            <Link
              to={`/workspaces/${encodeURIComponent(selected.id)}/projects`}
              className={primaryButtonClass}
            >
              Quản lý Projects <ArrowRight size={16} />
            </Link>
          </section>
        )}
      </div>

      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) cancelEdit();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="workspace-dialog-title"
            className="w-full max-w-lg rounded-2xl border border-brand/35 bg-[#18152C] p-5 shadow-2xl shadow-black/50 sm:p-6"
          >
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 id="workspace-dialog-title" className="text-lg font-semibold text-ink">
                  {editing ? 'Đổi tên Workspace' : 'Tạo Workspace mới'}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  {editing
                    ? 'Cập nhật tên của không gian làm việc.'
                    : 'Tạo không gian riêng để quản lý dự án API.'}
                </p>
              </div>
              <button
                type="button"
                onClick={cancelEdit}
                disabled={busy}
                aria-label="Đóng"
                className="rounded-lg p-2 text-muted hover:bg-panel-hover hover:text-ink"
              >
                <X size={19} />
              </button>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <label htmlFor="workspace-name" className="block text-sm text-muted">
                Tên Workspace
              </label>
              <input
                id="workspace-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={150}
                required
                placeholder="Ví dụ: Development"
                disabled={busy}
                className={inputClass}
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={cancelEdit} disabled={busy} className={buttonClass}>
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    busy || name.trim().length < 2 || (!editing && workspaces.length >= MAX_WORKSPACES)
                  }
                  className={primaryButtonClass}
                >
                  {busy ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo Workspace'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa Workspace"
        name={deleteTarget?.name ?? ''}
        description={`Hành động này sẽ xóa vĩnh viễn Workspace, ${deleteTarget?._count?.projects ?? 0} Project và dữ liệu liên quan.`}
        loading={busy}
        error={dialogError}
        onClose={() => {
          if (!busyRef.current) {
            setDeleteTarget(null);
            setDialogError(null);
          }
        }}
        onConfirm={confirmDelete}
      />
    </>
  );
}
