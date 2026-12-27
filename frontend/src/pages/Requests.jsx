import { useEffect, useMemo, useState } from 'react';
// API Monitor v4.1-B Cross Navigation & Validation Fix
import { Link, useSearchParams } from 'react-router';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  FolderKanban,
  Heart,
  Search,
  Tags,
  X,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createRequestApi, requestStudioPath } from '../services/requestApi';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import { getPageCache, putPageCache } from '../lib/pageCache';
import RequestForm from '../components/requests/RequestForm';
import DeleteRequestDialog from '../components/requests/DeleteRequestDialog';

const field =
  'min-w-0 rounded-xl border border-line bg-surface/80 px-3 py-2.5 text-sm text-ink outline-none focus:border-brand';
const methodColors = {
  GET: 'text-emerald-400',
  POST: 'text-amber-400',
  PUT: 'text-sky-400',
  PATCH: 'text-violet-400',
  DELETE: 'text-rose-400',
  HEAD: 'text-cyan-400',
  OPTIONS: 'text-blue-400',
};
const button =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink transition hover:border-brand/60 disabled:opacity-40';
const commaTags = (input) => [
  ...new Set(
    input
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];
const orderItems = (items, sort) =>
  [...items].sort((a, b) => {
    if (sort === 'favoritesFirst')
      return Number(b.isFavorite) - Number(a.isFavorite) || String(b.id).localeCompare(String(a.id));
    if (sort === 'nameAsc') return a.name.localeCompare(b.name) || String(b.id).localeCompare(String(a.id));
    if (sort === 'nameDesc') return b.name.localeCompare(a.name) || String(b.id).localeCompare(String(a.id));
    if (sort === 'updatedDesc' || sort === 'updatedAsc') {
      const diff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      return (sort === 'updatedDesc' ? diff : -diff) || String(b.id).localeCompare(String(a.id));
    }
    if (sort === 'createdDesc' || sort === 'createdAsc') {
      const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return (sort === 'createdDesc' ? diff : -diff) || String(b.id).localeCompare(String(a.id));
    }
    return 0;
  });

export default function Requests({ initialWorkspaceId = '', initialProjectId = '', manageLink = '' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialParam = (key, fallback = '') => searchParams.get(key) ?? fallback;

  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const api = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [workspaces, setWorkspaces] = useState(() => getPageCache(cacheUser, 'workspaces:list') ?? []);
  const [workspaceId, setWorkspaceId] = useState(initialParam('workspaceId', initialWorkspaceId));
  const [projectData, setProjectData] = useState({ workspaceId: null, items: [] });
  const projects = projectData.workspaceId === workspaceId ? projectData.items : [];
  const [search, setSearch] = useState(initialParam('search'));
  const [query, setQuery] = useState(initialParam('search'));
  const [projectId, setProjectId] = useState(initialParam('projectId', initialProjectId));
  const [method, setMethod] = useState(initialParam('method'));
  const [sort, setSort] = useState(initialParam('sort', 'favoritesFirst'));
  const [favorites, setFavorites] = useState(initialParam('favorites') === 'true');
  const [tagFilter, setTagFilter] = useState(initialParam('tag'));
  const [tagFilterInput, setTagFilterInput] = useState(initialParam('tag'));
  const [page, setPage] = useState(Math.max(1, Number(initialParam('page', '1')) || 1));
  const [reload, setReload] = useState(0);
  // v4.3: reflect approved AI-created Requests immediately, without F5.
  useEffect(() => {
    const handler = (e) => {
      if (e.detail?.mode === 'requests') setReload((n) => n + 1);
    };
    window.addEventListener('api-monitor:ai-updated', handler);
    return () => window.removeEventListener('api-monitor:ai-updated', handler);
  }, []);
  const [catalogState, setCatalogState] = useState(
    () =>
      getPageCache(
        cacheUser,
        'requests:catalog:' +
          JSON.stringify([query, workspaceId, projectId, method, sort, page, favorites, tagFilter]),
      ) ?? { key: null, data: { items: [], hasMore: false } },
  );
  const catalogKey = JSON.stringify([
    query,
    workspaceId,
    projectId,
    method,
    sort,
    page,
    favorites,
    tagFilter,
  ]);
  // Keep the last rendered cards visible while fetching updated data.
  const loading = catalogState.key === null;
  const catalog = catalogState.data;
  const [stats, setStats] = useState(
    () => getPageCache(cacheUser, 'requests:stats:' + JSON.stringify([workspaceId, projectId])) ?? null,
  );
  const [statsKey, setStatsKey] = useState(() => JSON.stringify([workspaceId, projectId]));
  const [selected, setSelected] = useState([]);
  const [tagTarget, setTagTarget] = useState(null);
  const [tagDraft, setTagDraft] = useState('');
  const [bulkDraft, setBulkDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // API Monitor UX Fix v4.1-B — direct CRUD in global API Requests
  const [requestForm, setRequestForm] = useState(null);
  const [requestDelete, setRequestDelete] = useState(null);
  const [requestFormError, setRequestFormError] = useState(null);
  const [requestDeleteError, setRequestDeleteError] = useState(null);
  const activeItems = catalog.items;
  const selectedOnPage = activeItems.filter((r) => selected.includes(r.id));
  // The URL is the durable representation of the selected filters.
  // This also carries the Workspace -> Library context across navigation/remounts.
  useEffect(() => {
    const next = new URLSearchParams();
    if (query) next.set('search', query);
    if (workspaceId) next.set('workspaceId', workspaceId);
    if (projectId) next.set('projectId', projectId);
    if (method) next.set('method', method);
    if (sort !== 'favoritesFirst') next.set('sort', sort);
    if (favorites) next.set('favorites', 'true');
    if (tagFilter) next.set('tag', tagFilter);
    if (page !== 1) next.set('page', String(page));
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [
    query,
    workspaceId,
    projectId,
    method,
    sort,
    favorites,
    tagFilter,
    page,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = tagFilterInput.trim();
      if (next !== tagFilter) {
        setTagFilter(next);
        setPage(1);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [tagFilterInput, tagFilter]);

  useEffect(() => {
    let active = true;
    workspaceApi
      .list()
      .then((data) => {
        if (active) {
          setWorkspaces(data);
          putPageCache(cacheUser, 'workspaces:list', data);
        }
      })
      .catch((e) => {
        if (active) setError(e?.message ?? 'Không tải được Workspaces.');
      });
    return () => {
      active = false;
    };
  }, [workspaceApi, cacheUser]);
  useEffect(() => {
    let active = true;
    if (workspaceId)
      projectApi
        .list(workspaceId)
        .then((data) => {
          if (active) setProjectData({ workspaceId, items: data });
        })
        .catch((e) => {
          if (active) setError(e?.message ?? 'Không tải được Projects.');
        });
    return () => {
      active = false;
    };
  }, [projectApi, workspaceId]);
  useEffect(() => {
    let active = true;
    api
      .catalog({ search: query, workspaceId, projectId, method, sort, page, favorites, tag: tagFilter })
      .then((data) => {
        if (active) {
          const next = { key: catalogKey, data };
          setCatalogState(next);
          putPageCache(cacheUser, 'requests:catalog:' + catalogKey, next);
          setSelected((old) => old.filter((id) => data.items.some((item) => item.id === id)));
          setError('');
        }
      })
      .catch((e) => {
        if (active) {
          setCatalogState((previous) =>
            previous.key === null ? { key: catalogKey, data: { items: [], hasMore: false } } : previous,
          );
          setError(e?.message ?? 'Không tải được thư viện API.');
        }
      });
    return () => {
      active = false;
    };
  }, [
    api,
    catalogKey,
    query,
    workspaceId,
    projectId,
    method,
    sort,
    page,
    favorites,
    tagFilter,
    reload,
    cacheUser,
  ]);
  useEffect(() => {
    let active = true;
    const key = JSON.stringify([workspaceId, projectId]);
    setStatsKey(key);
    setStats(getPageCache(cacheUser, 'requests:stats:' + key) ?? null);
    api
      .stats({ workspaceId, projectId })
      .then((data) => {
        if (active) {
          setStats(data);
          putPageCache(cacheUser, 'requests:stats:' + JSON.stringify([workspaceId, projectId]), data);
        }
      })
      .catch(() => {
        if (active) setStats(null);
      });
    return () => {
      active = false;
    };
  }, [api, workspaceId, projectId, reload, cacheUser]);

  // Only duplicate changes the result count. Organization edits update the current cards
  // in place instead of remounting the entire catalog after every click.
  async function perform(action, success, onSuccess, { refresh = false } = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await action();
      onSuccess?.(result);
      if (refresh) setReload((x) => x + 1);
      setTagTarget(null);
    } catch (e) {
      setError(e?.message ?? 'Không thực hiện được thao tác.');
    } finally {
      setBusy(false);
    }
  }
  function patchCards(patches) {
    setCatalogState((old) => {
      const items = old.data.items
        .map((item) => (patches[item.id] ? { ...item, ...patches[item.id] } : item))
        .filter((item) => (!favorites || item.isFavorite) && (!tagFilter || item.tags.includes(tagFilter)));
      return { ...old, data: { ...old.data, items: orderItems(items, sort) } };
    });
  }
  function setFilter(setter, value) {
    setter(value);
    setPage(1);
  }
  function toggleSelection(id) {
    setSelected((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  }
  function showTags(item) {
    setTagTarget(item);
    setTagDraft(item.tags.join(', '));
  }
  function saveTags(event) {
    event.preventDefault();
    if (!tagTarget || busy) return;
    const id = tagTarget.id;
    const tags = commaTags(tagDraft);
    perform(
      () => api.organize(id, { tags }),
      'Đã cập nhật tags.',
      () => patchCards({ [id]: { tags, updatedAt: new Date().toISOString() } }),
    );
  }
  function removeTag(item, tag) {
    const tags = item.tags.filter((t) => t !== tag);
    perform(
      () => api.organize(item.id, { tags }),
      `Đã xóa tag ${tag}.`,
      () => patchCards({ [item.id]: { tags, updatedAt: new Date().toISOString() } }),
    );
  }
  function toggleFavorite(item) {
    const isFavorite = !item.isFavorite;
    perform(
      () => api.organize(item.id, { isFavorite }),
      isFavorite ? 'Đã ghim Request.' : 'Đã bỏ ghim Request.',
      () => {
        patchCards({ [item.id]: { isFavorite, updatedAt: new Date().toISOString() } });
        setStats((old) =>
          old ? { ...old, favorites: Math.max(0, old.favorites + (isFavorite ? 1 : -1)) } : old,
        );
      },
    );
  }
  function applyBulk(operation) {
    const items = selectedOnPage;
    const ids = items.map((r) => r.id);
    if (!ids.length) return;
    const tags = commaTags(bulkDraft);
    const payload = { ids, operation, ...(operation === 'addTags' ? { tags } : {}) };
    const time = new Date().toISOString();
    perform(
      () => api.bulk(payload),
      `Đã cập nhật ${ids.length} request.`,
      () => {
        const patches = Object.fromEntries(
          items.map((item) => [
            item.id,
            operation === 'addTags'
              ? { tags: [...new Set([...item.tags, ...tags])], updatedAt: time }
              : { isFavorite: operation === 'favorite', updatedAt: time },
          ]),
        );
        patchCards(patches);
        if (operation !== 'addTags') {
          const change =
            items.filter((item) => item.isFavorite !== (operation === 'favorite')).length *
            (operation === 'favorite' ? 1 : -1);
          setStats((old) => (old ? { ...old, favorites: Math.max(0, old.favorites + change) } : old));
        } else setBulkDraft('');
        setSelected([]);
      },
    );
  }
  async function saveDirectRequest(payload) {
    if (busy || !requestForm) return;
    setBusy(true);
    setRequestFormError(null);
    try {
      if (requestForm.id)
        await api.update(requestForm.workspaceId, requestForm.projectId, requestForm.id, payload);
      else await api.create(workspaceId, projectId, payload);
      setRequestForm(null);
      setReload((n) => n + 1);
    } catch (e) {
      setRequestFormError(e);
    } finally {
      setBusy(false);
    }
  }
  async function removeDirectRequest(name) {
    if (busy || !requestDelete) return;
    setBusy(true);
    setRequestDeleteError(null);
    try {
      await api.remove(requestDelete.workspace.id, requestDelete.project.id, requestDelete.id, name);
      setRequestDelete(null);
      setSelected((s) => s.filter((id) => id !== requestDelete.id));
      setReload((n) => n + 1);
    } catch (e) {
      setRequestDeleteError(e);
    } finally {
      setBusy(false);
    }
  }
  const hasUnpinnedSelection = selectedOnPage.some((r) => !r.isFavorite);
  const hasPinnedSelection = selectedOnPage.some((r) => r.isFavorite);

  return (
    <>
      <PageHeader title="API Requests" description="Tìm kiếm, tổ chức và mở API trong mọi Project" />
      <div className="space-y-5">
        <section className="relative overflow-hidden rounded-2xl border border-brand/25 bg-gradient-to-r from-[#392143]/90 via-[#251936]/90 to-panel p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-14 -top-24 size-72 rounded-full bg-fuchsia-500/15 blur-3xl" />
          <div className="relative flex items-center gap-3">
            <span className="rounded-xl bg-brand/20 p-3 text-brand">
              <Code2 size={24} />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-ink">API Library</h2>
            </div>
          </div>
        </section>
        {stats && statsKey === JSON.stringify([workspaceId, projectId]) && (
          <section aria-label="Tổng quan API theo phạm vi" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[
              ['Projects', stats.projects],
              ['API Requests', stats.requests],
              ['Yêu thích', stats.favorites],
              ['Monitors', stats.monitors],
              ['Sự cố mở', stats.openIncidents],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-line bg-panel/70 p-4">
                <p className="text-xs text-muted">{label}</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-ink">{value}</p>
              </div>
            ))}
          </section>
        )}
        <section className="rounded-2xl border border-line bg-panel/70 p-4 sm:p-5" aria-label="Bộ lọc API">
          <form
            className="flex flex-col gap-3 lg:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setQuery(search.trim());
            }}
          >
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface/80 px-3 focus-within:border-brand">
              <Search size={18} className="shrink-0 text-muted" />
              <span className="sr-only">Tìm theo tên API</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-w-0 flex-1 !border-0 !bg-transparent !px-0 py-3 text-sm text-ink !outline-none !ring-0 !shadow-none focus:!border-0 focus:!outline-none focus:!ring-0 focus:!shadow-none focus-visible:!outline-none focus-visible:!ring-0"
                style={{ outline: 'none', boxShadow: 'none' }}
                placeholder="Tìm tên API..."
                maxLength={100}
              />
            </label>
            <button
              type="submit"
              className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              Tìm kiếm
            </button>
          </form>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Workspace
              <select
                className={field}
                value={workspaceId}
                onChange={(e) => {
                  setFilter(setWorkspaceId, e.target.value);
                  setProjectId('');
                }}
              >
                <option value="">Tất cả Workspace</option>
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Project
              <select
                className={field}
                disabled={!workspaceId}
                value={projectId}
                onChange={(e) => setFilter(setProjectId, e.target.value)}
              >
                <option value="">Tất cả Project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              HTTP Method
              <select className={field} value={method} onChange={(e) => setFilter(setMethod, e.target.value)}>
                <option value="">Tất cả Method</option>
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Sắp xếp
              <select className={field} value={sort} onChange={(e) => setFilter(setSort, e.target.value)}>
                <option value="updatedDesc">Cập nhật mới nhất</option>
                <option value="createdDesc">Tạo mới nhất</option>
                <option value="nameAsc">Tên A–Z</option>
                <option value="nameDesc">Tên Z–A</option>
                <option value="favoritesFirst">Yêu thích trước</option>
                <option value="updatedAsc">Cập nhật cũ nhất</option>
                <option value="createdAsc">Tạo cũ nhất</option>
              </select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm text-muted">
              <input
                type="checkbox"
                checked={favorites}
                onChange={(e) => setFilter(setFavorites, e.target.checked)}
              />
              <Heart size={15} /> Chỉ yêu thích
            </label>
            <label className="flex min-w-[190px] flex-1 flex-col gap-1 text-xs text-muted">
              Lọc theo Tag
              <input
                className={field}
                value={tagFilterInput}
                maxLength={24}
                placeholder="Nhập tag chính xác"
                onChange={(e) => setTagFilterInput(e.target.value)}
              />
            </label>
          </div>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted">Request thuộc Workspace / Project.</p>
            <Link to="/workspaces" className="font-medium text-sm text-brand hover:text-ink">
              Quản lý Workspaces / Projects
            </Link>
            {workspaceId && projectId && (
              <Link
                to={
                  '/workspaces/' +
                  encodeURIComponent(workspaceId) +
                  '/projects/' +
                  encodeURIComponent(projectId) +
                  '/requests?manage=1'
                }
                className="font-medium text-sm text-brand hover:text-ink"
              >
                Quản lý Request trong Project
              </Link>
            )}
          </div>
          <button
            type="button"
            disabled={busy || !workspaceId || !projectId}
            title={!workspaceId || !projectId ? 'Hãy chọn Workspace và Project ở bộ lọc' : 'Tạo API Request'}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => {
              setRequestFormError(null);
              setRequestForm({ id: null, workspaceId, projectId, request: null });
            }}
          >
            <Plus size={16} /> Tạo Request
          </button>
        </div>
        <section className="rounded-2xl border border-line bg-panel/70 p-4 sm:p-5" aria-label="Danh sách API">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="font-semibold text-ink">Requests đã lưu</h3>
            <span className="text-xs text-muted">Trang {page}</span>
          </div>
          {error && (
            <p
              role="alert"
              className="mb-3 rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down"
            >
              {error}
            </p>
          )}
          {!loading && activeItems.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/70 p-3">
              <label className="flex items-center gap-2 text-sm text-muted">
                <input
                  type="checkbox"
                  checked={selectedOnPage.length === activeItems.length}
                  onChange={(e) => setSelected(e.target.checked ? activeItems.map((r) => r.id) : [])}
                />{' '}
                Chọn trang này
              </label>
              <span className="text-xs text-muted">{selectedOnPage.length} đã chọn</span>
              <button
                className={button}
                type="button"
                disabled={busy || !hasUnpinnedSelection}
                onClick={() => applyBulk('favorite')}
              >
                Ghim
              </button>
              <button
                className={button}
                type="button"
                disabled={busy || !hasPinnedSelection}
                onClick={() => applyBulk('unfavorite')}
              >
                Bỏ ghim
              </button>
              <div className="relative">
                <input
                  className={`${field} w-44 pr-9`}
                  value={bulkDraft}
                  onChange={(e) => setBulkDraft(e.target.value)}
                  maxLength={249}
                  placeholder="Tags: qa, prod"
                  aria-label="Tags gắn hàng loạt"
                />
                {bulkDraft && (
                  <button
                    type="button"
                    onClick={() => setBulkDraft('')}
                    aria-label="Xóa nội dung tags hàng loạt"
                    title="Xóa nội dung"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-brand/15 hover:text-ink"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <button
                className={button}
                type="button"
                disabled={busy || !selectedOnPage.length || !bulkDraft.trim()}
                onClick={() => applyBulk('addTags')}
              >
                Gắn tags
              </button>
            </div>
          )}
          {loading ? (
            <p role="status" className="py-10 text-center text-sm text-muted">
              Đang tải Requests...
            </p>
          ) : !activeItems.length ? (
            <div className="rounded-xl border border-dashed border-line p-9 text-center">
              <FolderKanban size={28} className="mx-auto mb-2 text-brand" />
              <p className="font-medium text-ink">Không tìm thấy Request</p>
              <p className="mt-2 text-sm text-muted">Thử đổi bộ lọc hoặc tạo API trong một Project.</p>
              <Link to="/workspaces" className="mt-3 inline-block text-sm text-brand">
                Quản lý Workspaces
              </Link>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {activeItems.map((item) => (
                <article
                  key={item.id}
                  className="min-w-0 rounded-xl border border-line bg-gradient-to-br from-[#29203E]/90 via-[#1D2037]/90 to-surface p-4 transition hover:border-brand/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex gap-2 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        onChange={() => toggleSelection(item.id)}
                        aria-label={`Chọn ${item.name}`}
                      />
                      <span className={`font-bold ${methodColors[item.method] ?? 'text-muted'}`}>
                        {item.method}
                      </span>
                    </label>
                    <button
                      className="rounded-lg p-2 text-muted hover:bg-brand/10 hover:text-brand"
                      type="button"
                      disabled={busy}
                      title={item.isFavorite ? 'Bỏ yêu thích' : 'Ghim yêu thích'}
                      aria-label={item.isFavorite ? 'Bỏ yêu thích' : 'Ghim yêu thích'}
                      onClick={() => toggleFavorite(item)}
                    >
                      <Heart
                        size={18}
                        fill={item.isFavorite ? 'currentColor' : 'none'}
                        className={item.isFavorite ? 'text-pink-400' : ''}
                      />
                    </button>
                  </div>
                  <Link
                    to={requestStudioPath(item.workspace.id, item.project.id, item.id)}
                    className="group mt-3 block focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    <h4 className="truncate font-semibold text-ink group-hover:text-brand" title={item.name}>
                      {item.name}
                    </h4>
                    <p className="mt-2 truncate font-mono text-xs text-muted" title={item.url}>
                      {item.url}
                    </p>
                    <div className="mt-3 flex items-center gap-1 text-xs text-brand">
                      Mở Studio <ArrowUpRight size={14} />
                    </div>
                  </Link>
                  <div className="mt-3 flex flex-wrap gap-1">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md bg-brand/15 px-2 py-1 text-[11px] text-brand"
                      >
                        {tag}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => removeTag(item, tag)}
                          title={`Xóa tag ${tag}`}
                          aria-label={`Xóa tag ${tag} khỏi ${item.name}`}
                          className="rounded-full p-0.5 transition-colors hover:bg-brand/25 focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
                    <span className="min-w-0 truncate text-xs text-muted">
                      {item.workspace.name} / {item.project.name}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className={button}
                        disabled={busy}
                        title="Sửa Request"
                        aria-label="Sửa Request"
                        onClick={() => {
                          setRequestFormError(null);
                          setRequestForm({
                            id: item.id,
                            workspaceId: item.workspace.id,
                            projectId: item.project.id,
                            request: item,
                          });
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className={button}
                        disabled={busy}
                        title="Xóa Request"
                        aria-label="Xóa Request"
                        onClick={() => {
                          setRequestDeleteError(null);
                          setRequestDelete(item);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                      <button
                        type="button"
                        className={button}
                        disabled={busy}
                        title="Chỉnh tags"
                        onClick={() => showTags(item)}
                      >
                        <Tags size={15} />
                      </button>
                      <button
                        type="button"
                        className={button}
                        disabled={busy}
                        title="Nhân bản request"
                        onClick={() =>
                          perform(() => api.duplicate(item.id), 'Đã nhân bản Request và Assertions.', null, {
                            refresh: true,
                          })
                        }
                      >
                        <Copy size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="mt-5 flex items-center justify-between">
            <button
              className={button}
              disabled={busy || loading || page <= 1}
              onClick={() => setPage((n) => Math.max(1, n - 1))}
            >
              <ChevronLeft size={16} /> Trước
            </button>
            <span className="text-xs text-muted">Trang {page}</span>
            <button
              className={button}
              disabled={busy || loading || !catalog.hasMore}
              onClick={() => setPage((n) => n + 1)}
            >
              Sau <ChevronRight size={16} />
            </button>
          </div>
        </section>
      </div>
      {tagTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setTagTarget(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Chỉnh sửa Tags"
            onSubmit={saveTags}
            className="w-full max-w-md rounded-2xl border border-line bg-panel p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Tags · {tagTarget.name}</h2>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setTagTarget(null)}
                className="text-muted"
              >
                <X size={18} />
              </button>
            </div>
            <label className="mt-4 block text-sm text-muted">
              Phân cách bằng dấu phẩy
              <div className="relative mt-2">
                <input
                  autoFocus
                  className={`${field} w-full pr-10`}
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  maxLength={249}
                  placeholder="critical, qa, production"
                />
                {tagDraft && (
                  <button
                    type="button"
                    onClick={() => setTagDraft('')}
                    aria-label="Xóa nội dung ô tags"
                    title="Xóa nội dung"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-brand/15 hover:text-ink"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </label>
            <p className="mt-2 text-xs text-muted">Tối đa 10 tags, mỗi tag 1–24 ký tự.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setTagTarget(null)} className={button}>
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-brand px-4 py-2 text-sm text-white disabled:opacity-50"
              >
                {busy ? 'Đang lưu...' : 'Lưu tags'}
              </button>
            </div>
          </form>
        </div>
      )}
      {requestForm && (
        <RequestForm
          key={requestForm.id || 'new-request'}
          initialRequest={requestForm.request}
          busy={busy}
          error={requestFormError}
          onClose={() => {
            if (!busy) setRequestForm(null);
          }}
          onSave={saveDirectRequest}
        />
      )}
      {requestDelete && (
        <DeleteRequestDialog
          key={requestDelete.id}
          request={requestDelete}
          busy={busy}
          error={requestDeleteError}
          onClose={() => {
            if (!busy) setRequestDelete(null);
          }}
          onConfirm={removeDirectRequest}
        />
      )}
    </>
  );
}
