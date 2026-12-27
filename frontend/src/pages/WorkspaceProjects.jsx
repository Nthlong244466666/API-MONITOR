import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, FolderKanban, Plus, Search, Layers3 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getPageCache, putPageCache, dropPageCache } from '../lib/pageCache';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import PageHeader from '../components/layout/PageHeader';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import ProjectCard from '../components/projects/ProjectCard';
import ProjectForm from '../components/projects/ProjectForm';

const MAX_PROJECTS = 50;
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink transition hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-50';
const primaryClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50';

export default function WorkspaceProjects() {
  const { workspaceId } = useParams();
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const initial = useMemo(() => getPageCache(cacheUser, 'projects:' + workspaceId), [cacheUser, workspaceId]);
  const [workspace, setWorkspace] = useState(() => initial?.workspace ?? null);
  const [projects, setProjects] = useState(() => initial?.projects ?? []);
  const [loading, setLoading] = useState(() => !initial);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const requestRef = useRef(0);
  const lastWorkspaceRef = useRef(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [formOpen, setFormOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectName, setProjectName] = useState('');
  const [description, setDescription] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [dialogError, setDialogError] = useState(null);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState(() => (initial ? workspaceId : null));

  const isCurrent = loadedWorkspaceId === workspaceId;
  const visibleProjects = isCurrent ? projects : [];
  const atLimit = visibleProjects.length >= MAX_PROJECTS;
  const filtered = visibleProjects
    .filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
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
  const resetForm = useCallback(() => {
    setFormOpen(false);
    setEditingProjectId(null);
    setProjectName('');
    setDescription('');
  }, []);

  useEffect(() => {
    let active = true;
    const requestId = ++requestRef.current;
    const cached = getPageCache(cacheUser, 'projects:' + workspaceId);
    setLoading(!cached);
    setWorkspace(cached?.workspace ?? null);
    setProjects(cached?.projects ?? []);
    setLoadedWorkspaceId(cached ? workspaceId : null);
    setError(null);
    if (lastWorkspaceRef.current !== workspaceId) {
      setNotice('');
      resetForm();
      setDeleteTarget(null);
      setDialogError(null);
      setQuery('');
      lastWorkspaceRef.current = workspaceId;
    }

    // Resolve workspace ownership before exposing its projects.
    workspaceApi
      .list()
      .then((items) => {
        if (!active || requestId !== requestRef.current) return;
        const found = items.find((item) => item.id === workspaceId);
        if (!found) {
          const err = new Error('Workspace not found or you do not have access.');
          err.code = 'WORKSPACE_NOT_FOUND';
          throw err;
        }
        return projectApi.list(workspaceId).then((data) => ({ found, data }));
      })
      .then((result) => {
        if (!active || requestId !== requestRef.current || !result) return;
        setWorkspace(result.found);
        setProjects(result.data);
        setLoadedWorkspaceId(workspaceId);
        putPageCache(cacheUser, 'projects:' + workspaceId, {
          workspace: result.found,
          projects: result.data,
        });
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
  }, [workspaceApi, projectApi, workspaceId, reload, resetForm, cacheUser]);

  function refresh() {
    if (busyRef.current || loading) return;
    clearMessages();
    setReload((value) => value + 1);
  }

  function startCreate() {
    if (busyRef.current || atLimit || !isCurrent) return;
    clearMessages();
    setEditingProjectId(null);
    setProjectName('');
    setDescription('');
    setFormOpen(true);
  }

  function startEdit(project) {
    if (busyRef.current || !isCurrent) return;
    clearMessages();
    setEditingProjectId(project.id);
    setProjectName(project.name);
    setDescription(project.description ?? '');
    setFormOpen(true);
  }

  async function submitProject(event) {
    event.preventDefault();
    const name = projectName.trim();
    if (
      busyRef.current ||
      !isCurrent ||
      !workspace ||
      name.length < 2 ||
      name.length > 150 ||
      description.length > 1000
    )
      return;
    if (!editingProjectId && atLimit) return;
    const actionWorkspaceId = workspaceId;
    const editingId = editingProjectId;
    busyRef.current = true;
    setBusy(true);
    clearMessages();
    try {
      const data = { name, description: description.trim() || null };
      if (editingId) {
        const updated = await projectApi.update(actionWorkspaceId, editingId, data);
        ++requestRef.current;
        setProjects((previous) => {
          const next = previous.map((item) => (item.id === editingId ? updated : item));
          putPageCache(cacheUser, 'projects:' + workspaceId, { workspace, projects: next });
          return next;
        });
      } else {
        const created = await projectApi.create(actionWorkspaceId, data);
        ++requestRef.current;
        setProjects((previous) => {
          const next = [created, ...previous.filter((item) => item.id !== created.id)];
          putPageCache(cacheUser, 'projects:' + workspaceId, { workspace, projects: next });
          return next;
        });
      }
      resetForm();
      setReload((value) => value + 1);
    } catch (err) {
      setError(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function confirmDelete(confirmName) {
    if (!deleteTarget || busyRef.current || !isCurrent) return;
    const target = deleteTarget;
    busyRef.current = true;
    setBusy(true);
    setDialogError(null);
    clearMessages();
    try {
      await projectApi.remove(workspaceId, target.id, confirmName);
      ++requestRef.current;
      setProjects((previous) => {
        const next = previous.filter((item) => item.id !== target.id);
        putPageCache(cacheUser, 'projects:' + workspaceId, { workspace, projects: next });
        return next;
      });
      setDeleteTarget(null);
      resetForm();
      setNotice('Đã xóa Project.');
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
      <PageHeader title="Projects" description="Tổ chức các dự án API theo không gian làm việc" />
      <div className="space-y-5">
        <Link to="/workspaces" className="inline-flex items-center gap-2 text-sm text-muted hover:text-brand">
          <ArrowLeft size={16} /> Về Workspaces
        </Link>
        {error && (
          <div role="alert" className="rounded-lg border border-down/40 bg-down/10 p-4 text-sm text-down">
            {error.message || 'Could not load projects.'}
            {import.meta.env.DEV && error.code ? ` (${error.code})` : ''}
          </div>
        )}
        {notice && (
          <p role="status" className="text-sm text-up">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-brand/25 bg-gradient-to-r from-[#332044]/90 via-[#231C3C] to-panel p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-brand/15 p-3 text-brand">
              <Layers3 size={24} />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-ink">
                {isCurrent ? workspace.name : 'Workspace Projects'}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {isCurrent
                  ? `${visibleProjects.length} / ${MAX_PROJECTS} dự án`
                  : loading
                    ? 'Đang tải...'
                    : 'Workspace không khả dụng'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={startCreate}
              disabled={busy || loading || !isCurrent || atLimit}
              className={primaryClass}
            >
              <Plus size={16} /> Tạo Project
            </button>
          </div>
        </div>
        {atLimit && <p className="text-sm text-muted">Workspace đã đạt giới hạn {MAX_PROJECTS} dự án.</p>}
        {formOpen && isCurrent && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !busy) resetForm();
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={editingProjectId ? 'Sửa Project' : 'Tạo Project'}
              className="w-full max-w-xl"
            >
              <ProjectForm
                name={projectName}
                description={description}
                onNameChange={setProjectName}
                onDescriptionChange={setDescription}
                onSubmit={submitProject}
                onCancel={resetForm}
                editing={Boolean(editingProjectId)}
                busy={busy}
                atLimit={atLimit}
              />
            </section>
          </div>
        )}
        {isCurrent && (
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-panel/70 px-4 py-3 focus-within:border-brand">
              <Search size={16} className="text-muted" />
              <span className="sr-only">Tìm Project</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tìm Project..."
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-muted">
              Sắp xếp
              <select
                aria-label="Sắp xếp Projects"
                className="rounded-xl border border-line bg-panel/70 px-3 py-2 text-sm text-ink"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="newest">Mới tạo</option>
                <option value="oldest">Cũ nhất</option>
                <option value="nameAsc">Tên A–Z</option>
                <option value="nameDesc">Tên Z–A</option>
              </select>
            </label>
          </div>
        )}
        {loading ? (
          <div role="status" className="rounded-xl border border-line p-8 text-center text-sm text-muted">
            Đang tải Projects...
          </div>
        ) : isCurrent && visibleProjects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-10 text-center">
            <FolderKanban size={32} className="mx-auto mb-3 text-muted" />
            <p className="text-sm text-muted">Chưa có Project. Hãy tạo dự án đầu tiên.</p>
          </div>
        ) : isCurrent && filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">
            Không tìm thấy Project phù hợp.
          </div>
        ) : isCurrent ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                workspaceId={workspaceId}
                busy={busy}
                onEdit={startEdit}
                onDelete={(target) => {
                  if (!busyRef.current) {
                    setDialogError(null);
                    setDeleteTarget(target);
                  }
                }}
              />
            ))}
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa Project"
        name={deleteTarget?.name ?? ''}
        description="Hành động này sẽ xóa vĩnh viễn Project và dữ liệu liên quan."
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
