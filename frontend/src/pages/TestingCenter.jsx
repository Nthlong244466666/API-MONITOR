import { controlClasses } from '../components/ui/controlStyles';
import { statuses, stamp, INITIAL, workflowDraftMemory } from '../lib/testingCenterView';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
// API Monitor v4.1-B Unified UX Polish
// API Monitor v4.1-B Cross Navigation & Validation Fix
import {
  ArrowDown,
  ArrowUp,
  Download,
  Play,
  Plus,
  Trash2,
  X,
  StopCircle,
  Save,
  GitCompareArrows,
  AlertTriangle,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { getPageCache, putPageCache, dropPageCache } from '../lib/pageCache';
import { createRequestApi } from '../services/requestApi';
import { createTestingApi } from '../services/testingApi';
import { createEnvironmentApi } from '../services/environmentApi';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import RunSummary from '../components/testing/RunSummary';
import WorkflowStepSettings, { WorkflowPreview } from '../components/testing/WorkflowStepSettings';
import ActionDialog from '../components/ui/ActionDialog';
import { downloadReport, csvReport } from '../services/testingReport';

const btn = controlClasses.testing.button;
const input = controlClasses.testing.input;
export default function TestingCenter() {
  const [searchParams] = useSearchParams();
  const [quickVariableOpen, setQuickVariableOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickValue, setQuickValue] = useState('');
  const [quickSecret, setQuickSecret] = useState(false);
  const [quickEnvName, setQuickEnvName] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState('');
  const [readyToRestore, setReadyToRestore] = useState(false);
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const requestApi = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const api = useMemo(() => createTestingApi(apiFetch), [apiFetch]);
  const envApi = useMemo(() => createEnvironmentApi(apiFetch), [apiFetch]);
  // API Monitor UX Fix v4.1-B — scoped request picker and Environment references
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [workspaceOptions, setWorkspaceOptions] = useState(
    () => getPageCache(cacheUser, 'workspaces:list') ?? [],
  );
  const [projectOptions, setProjectOptions] = useState([]);
  const [libraryWorkspaceId, setLibraryWorkspaceId] = useState('');
  const [libraryProjectId, setLibraryProjectId] = useState('');
  const [environmentVariables, setEnvironmentVariables] = useState([]);
  const [environments, setEnvironments] = useState(
    () => getPageCache(cacheUser, 'environments:list')?.items ?? [],
  );
  const [selectedEnvironment, setSelectedEnvironment] = useState('');
  const [collections, setCollections] = useState(
    () => getPageCache(cacheUser, 'testing:collections:' + JSON.stringify(['', 1, 'ALL']))?.items ?? [],
  );
  const [collectionTotal, setCollectionTotal] = useState(
    () => getPageCache(cacheUser, 'testing:collections:' + JSON.stringify(['', 1, 'ALL']))?.total ?? 0,
  );
  const [search, setSearch] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [runState, setRunState] = useState('ALL');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const handler = (e) => {
      if (e.detail?.mode === 'testing') setReload((n) => n + 1);
    };
    window.addEventListener('api-monitor:ai-updated', handler);
    return () => window.removeEventListener('api-monitor:ai-updated', handler);
  }, []);
  const [currentId, setCurrentId] = useState('');
  const [draft, setDraft] = useState(INITIAL);
  const [savedDraft, setSavedDraft] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [catalog, setCatalog] = useState(
    () => getPageCache(cacheUser, 'testing:catalog:' + JSON.stringify(['', '', '', 1]))?.items ?? [],
  );
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogMore, setCatalogMore] = useState(() =>
    Boolean(getPageCache(cacheUser, 'testing:catalog:' + JSON.stringify(['', '', '', 1]))?.hasMore),
  );
  const [run, setRun] = useState(null);
  const [runs, setRuns] = useState([]);
  const [runPage, setRunPage] = useState(1);
  const [runTotal, setRunTotal] = useState(0);
  const [compareIds, setCompareIds] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Environment values are fetched by the backend; never store them in a draft.
  const active = ['PENDING', 'RUNNING'].includes(run?.status);
  const dirty = !isNew && currentId && savedDraft !== JSON.stringify(draft);
  // Ephemeral draft: restored only after an explicit trip to Environments.
  const stashDraft = () => {
    try {
      sessionStorage.setItem(
        'am:testing:draft:v41',
        JSON.stringify({ draft, savedDraft, isNew, currentId, selectedEnvironment, timestamp: Date.now() }),
      );
    } catch {
      /* sessionStorage unavailable: navigation still works */
    }
  };
  useEffect(() => {
    const memory = user?.id ? workflowDraftMemory.get(user.id) : null;
    let saved = memory;
    // Tương thích bản cũ: mở Environments/API Requests từ link trong Testing Center.
    try {
      const raw = sessionStorage.getItem('am:testing:draft:v41');
      if (raw) {
        sessionStorage.removeItem('am:testing:draft:v41');
        if (!saved) {
          const item = JSON.parse(raw);
          if (Date.now() - item.timestamp < 30 * 60 * 1000) saved = item;
        }
      }
    } catch {
      /* chỉ giữ trong RAM nếu sessionStorage không khả dụng */
    }
    if (saved?.draft && Array.isArray(saved.draft.steps)) {
      setDraft(saved.draft);
      setSavedDraft(saved.savedDraft);
      setCurrentId(saved.currentId || '');
      setIsNew(Boolean(saved.isNew));
      setSelectedEnvironment(saved.selectedEnvironment || '');
    }
    setReadyToRestore(true);
  }, [user?.id]);
  useEffect(() => {
    if (!readyToRestore || !user?.id) return;
    workflowDraftMemory.set(user.id, { draft, savedDraft, isNew, currentId, selectedEnvironment });
  }, [readyToRestore, user?.id, draft, savedDraft, isNew, currentId, selectedEnvironment]);
  useEffect(() => {
    if (!readyToRestore) return;
    const incoming = searchParams.get('environmentId');
    if (incoming) setSelectedEnvironment(incoming);
  }, [readyToRestore, searchParams]);
  async function saveQuickVariable(event) {
    event.preventDefault();
    if (quickBusy) return;
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(quickName.trim())) {
      setQuickError('Tên biến phải bắt đầu bằng chữ hoặc dấu gạch dưới, không chứa dấu cách.');
      return;
    }
    setQuickBusy(true);
    setQuickError('');
    try {
      let envId = selectedEnvironment;
      if (!envId) {
        if (quickEnvName.trim().length < 2) throw Error('Hãy nhập tên Environment (ít nhất 2 ký tự).');
        const created = await envApi.create({ name: quickEnvName.trim(), description: '' });
        envId = created.id;
        const newList = await envApi.list();
        setEnvironments(newList.items || []);
        setSelectedEnvironment(envId);
      }
      await envApi.saveVariable(envId, { name: quickName.trim(), value: quickValue, isSecret: quickSecret });
      const updated = await envApi.variables(envId);
      setEnvironmentVariables(updated || []);
      setQuickVariableOpen(false);
      setQuickName('');
      setQuickValue('');
      setQuickSecret(false);
      setQuickEnvName('');
    } catch (e) {
      setQuickError(e?.message || 'Không lưu được biến.');
    } finally {
      setQuickBusy(false);
    }
  }
  const validateDraft = () => {
    for (let i = 0; i < draft.steps.length; i++) {
      const step = draft.steps[i];
      for (const rule of step.extractRules || []) {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(rule.name || ''))
          return `Bước ${i + 1}: Nhập tên biến trích xuất hợp lệ (ví dụ postId).`;
        if (
          !/^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*$/.test(rule.path || '') ||
          rule.path.length > 256
        )
          return `Bước ${i + 1}: JSON Path phải có dạng id hoặc data.token.`;
      }
      if ((step.urlTemplate || '').length > 2048) return `Bước ${i + 1}: URL Template quá 2048 ký tự.`;
      const p = step.workflowPolicy;
      if (p?.condition && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(p.condition.variable || ''))
        return `Bước ${i + 1}: tên biến điều kiện không hợp lệ.`;
      if (
        p &&
        (!Number.isInteger(p.delayMs) ||
          p.delayMs < 0 ||
          p.delayMs > 10000 ||
          !Number.isInteger(p.retry?.maxRetries) ||
          p.retry.maxRetries < 0 ||
          p.retry.maxRetries > 3 ||
          !Number.isInteger(p.retry?.baseDelayMs) ||
          p.retry.baseDelayMs < 0 ||
          p.retry.baseDelayMs > 3000)
      )
        return `Bước ${i + 1}: Delay hoặc Retry vượt giới hạn.`;
      if (
        p?.retry?.maxRetries > 0 &&
        !['GET', 'HEAD', 'OPTIONS'].includes(step.method) &&
        !p.retry.allowUnsafe
      )
        return `Bước ${i + 1}: phải xác nhận Retry cho ${step.method}.`;
    }
    return '';
  };

  useEffect(() => {
    let mounted = true;
    envApi
      .list()
      .then((data) => {
        if (mounted) {
          setEnvironments(data.items || []);
          putPageCache(cacheUser, 'environments:list', {
            items: data.items || [],
            encryptionReady: Boolean(data.encryptionReady),
          });
        }
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [envApi]);
  useEffect(() => {
    let mounted = true;
    const key = 'testing:collections:' + JSON.stringify([search, page, runState]);
    const cached = getPageCache(cacheUser, key);
    setCollections(cached?.items ?? []);
    setCollectionTotal(cached?.total ?? 0);
    api
      .collections(search, page, runState)
      .then((data) => {
        if (!mounted) return;
        const next = { items: data.items || [], total: data.total || 0 };
        putPageCache(cacheUser, key, next);
        setCollections((old) => (JSON.stringify(old) === JSON.stringify(next.items) ? old : next.items));
        setCollectionTotal(next.total);
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [api, search, page, runState, reload, cacheUser]);
  useEffect(() => {
    let alive = true;
    workspaceApi
      .list()
      .then((items) => {
        if (alive) {
          setWorkspaceOptions(items || []);
          putPageCache(cacheUser, 'workspaces:list', items || []);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [workspaceApi]);
  useEffect(() => {
    let alive = true;
    const key = 'testing:projects:' + libraryWorkspaceId;
    setProjectOptions(libraryWorkspaceId ? (getPageCache(cacheUser, key) ?? []) : []);
    if (libraryWorkspaceId)
      projectApi
        .list(libraryWorkspaceId)
        .then((items) => {
          if (alive) {
            setProjectOptions(items || []);
            putPageCache(cacheUser, key, items || []);
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    return () => {
      alive = false;
    };
  }, [projectApi, libraryWorkspaceId, cacheUser]);
  useEffect(() => {
    let alive = true;
    const key = 'environments:variables:' + selectedEnvironment;
    setEnvironmentVariables(selectedEnvironment ? (getPageCache(cacheUser, key) ?? []) : []);
    if (selectedEnvironment)
      envApi
        .variables(selectedEnvironment)
        .then((items) => {
          if (alive) {
            setEnvironmentVariables(items || []);
            putPageCache(cacheUser, key, items || []);
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    return () => {
      alive = false;
    };
  }, [envApi, selectedEnvironment, cacheUser]);
  useEffect(() => {
    let mounted = true;
    const key =
      'testing:catalog:' + JSON.stringify([catalogSearch, libraryWorkspaceId, libraryProjectId, catalogPage]);
    const cached = getPageCache(cacheUser, key);
    setCatalog(cached?.items ?? []);
    setCatalogMore(Boolean(cached?.hasMore));
    requestApi
      .catalog({
        search: catalogSearch,
        workspaceId: libraryWorkspaceId,
        projectId: libraryProjectId,
        page: catalogPage,
        limit: 20,
        sort: 'nameAsc',
      })
      .then((data) => {
        if (!mounted) return;
        const next = { items: data.items || [], hasMore: Boolean(data.hasMore) };
        putPageCache(cacheUser, key, next);
        setCatalog((old) => (JSON.stringify(old) === JSON.stringify(next.items) ? old : next.items));
        setCatalogMore(next.hasMore);
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [requestApi, catalogSearch, catalogPage, libraryWorkspaceId, libraryProjectId, cacheUser]);
  useEffect(() => {
    let mounted = true;
    if (!currentId) {
      setRuns([]);
      setRunTotal(0);
      return;
    }
    const key = 'testing:runs:' + JSON.stringify([currentId, runPage]);
    const cached = getPageCache(cacheUser, key);
    setRuns(cached?.items ?? []);
    setRunTotal(cached?.total ?? 0);
    api
      .runs(currentId, runPage)
      .then((data) => {
        if (mounted) {
          const next = { items: data.items || [], total: data.total || 0 };
          putPageCache(cacheUser, key, next);
          setRuns(next.items);
          setRunTotal(next.total);
        }
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [api, currentId, runPage, reload, cacheUser]);
  useEffect(() => {
    if (!run?.id || !active) return undefined;
    let mounted = true;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const latest = await api.getRun(run.id);
        if (!mounted) return;
        setRun((old) => (JSON.stringify(old) === JSON.stringify(latest) ? old : latest));
        if (!['PENDING', 'RUNNING'].includes(latest.status)) setReload((x) => x + 1);
      } catch (e) {
        if (mounted) setError(e.message);
      }
    };
    const timer = setInterval(() => void poll(), 1500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [api, run?.id, active]);

  async function perform(fn, success) {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const value = await fn();
      if (success) setInfo(success);
      return value;
    } catch (e) {
      setError(e?.message || 'Thao tác thất bại.');
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function selectCollection(id) {
    if (busy) return;
    const data = await perform(() => api.getCollection(id));
    if (!data) return;
    const loadedDraft = {
      name: data.name,
      description: data.description || '',
      stopOnFailure: data.stopOnFailure,
      steps: data.steps.map((s) => ({
        requestId: s.requestId,
        name: s.name,
        method: s.method,
        extractRules: s.extractRules || [],
        urlTemplate: s.urlTemplate || '',
        workflowPolicy: s.workflowPolicy || null,
      })),
    };
    setCurrentId(id);
    setDraft(loadedDraft);
    setSavedDraft(JSON.stringify(loadedDraft));
    setIsNew(false);
    setRun(null);
    setRunPage(1);
    setCompareIds([]);
    setComparison(null);
  }
  function newCollection() {
    setIsNew(true);
    setCurrentId('');
    setDraft(INITIAL);
    setSavedDraft(null);
    setRun(null);
    setRuns([]);
    setCompareIds([]);
    setComparison(null);
  }
  function insertEnvironmentVariable(index, name) {
    if (!name) return;
    setDraft((p) => ({
      ...p,
      steps: p.steps.map((step, i) =>
        i === index ? { ...step, urlTemplate: (step.urlTemplate || '') + '{{' + name + '}}' } : step,
      ),
    }));
  }
  function updateExtractRules(index, rules) {
    setDraft((p) => ({
      ...p,
      steps: p.steps.map((s, i) => (i === index ? { ...s, extractRules: rules } : s)),
    }));
  }
  function move(i, delta) {
    setDraft((p) => {
      const arr = [...p.steps],
        to = i + delta;
      if (to < 0 || to >= arr.length) return p;
      [arr[i], arr[to]] = [arr[to], arr[i]];
      return { ...p, steps: arr };
    });
  }
  const isSelected = (id) => draft.steps.some((s) => s.requestId === id);
  const known = new Map(
    [...catalog, ...draft.steps].filter((x) => x.id || x.requestId).map((x) => [x.id || x.requestId, x]),
  );
  function addRequest(item) {
    setDraft((p) =>
      p.steps.length >= 30 || p.steps.some((s) => s.requestId === item.id)
        ? p
        : {
            ...p,
            steps: [
              ...p.steps,
              {
                requestId: item.id,
                name: item.name,
                method: item.method,
                extractRules: [],
                urlTemplate: '',
                workflowPolicy: null,
              },
            ],
          },
    );
  }
  async function save() {
    const validation = validateDraft();
    if (validation) {
      setError(validation);
      return;
    }
    const payload = {
      ...draft,
      steps: draft.steps.map((s) => ({
        requestId: s.requestId,
        extractRules: s.extractRules || [],
        urlTemplate: s.urlTemplate || '',
        workflowPolicy: s.workflowPolicy ?? null,
      })),
    };
    const result = await perform(
      () => (isNew ? api.createCollection(payload) : api.updateCollection(currentId, payload)),
      'Đã lưu Collection.',
    );
    if (result) {
      const nextDraft = {
        name: result.name,
        description: result.description,
        stopOnFailure: result.stopOnFailure,
        steps: result.steps.map((x) => ({
          requestId: x.requestId,
          name: known.get(x.requestId)?.name || x.requestId,
          method: known.get(x.requestId)?.method || '',
          extractRules: x.extractRules || [],
          urlTemplate: x.urlTemplate || '',
          workflowPolicy: x.workflowPolicy || null,
        })),
      };
      setCurrentId(result.id);
      setIsNew(false);
      setDraft(nextDraft);
      setSavedDraft(JSON.stringify(nextDraft));
      dropPageCache(cacheUser, 'testing:collections:' + JSON.stringify([search, page, runState]));
      setReload((x) => x + 1);
    }
  }
  async function destroy() {
    if (!currentId || busy) return;
    const done = await perform(() => api.deleteCollection(currentId));
    if (done) {
      setDeleteOpen(false);
      newCollection();
      setIsNew(false);
      dropPageCache(cacheUser, 'testing:collections:' + JSON.stringify([search, page, runState]));
      setReload((x) => x + 1);
    }
  }
  async function start() {
    if (!currentId) return;
    if (dirty) {
      setError('Bạn cần lưu thay đổi Collection trước khi chạy.');
      return;
    }
    const created = await perform(() => api.run(currentId, selectedEnvironment || null));
    if (created) {
      setRun(created);
      setReload((x) => x + 1);
    }
  }
  async function viewRun(id) {
    const item = await perform(() => api.getRun(id));
    if (item) setRun(item);
  }
  async function cancel() {
    if (!run?.id) return;
    const item = await perform(() => api.cancel(run.id), 'Đã yêu cầu hủy sau bước đang thực thi.');
    if (item) setRun(item);
  }
  async function exportReport(type) {
    if (!run?.id) return;
    const report = await perform(() => api.report(run.id));
    if (!report) return;
    downloadReport(
      type === 'json' ? JSON.stringify(report, null, 2) : csvReport(report),
      `api-monitor-run-${run.id}.${type}`,
      type === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8',
    );
  }
  async function compare() {
    if (compareIds.length !== 2) return;
    const result = await perform(() => api.compare(compareIds[0], compareIds[1]));
    if (result) setComparison(result);
  }

  return (
    <>
      <PageHeader
        title="Testing Center"
        description="Quản lý bộ kiểm thử, chạy hàng loạt và xem lịch sử từng bước"
      />
      <div className="mb-4 flex justify-end">
        <Link
          to="/testing/scenarios"
          className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:border-brand/60"
        >
          Scenarios & Regression
        </Link>
      </div>
      <div className="mb-4 flex justify-end">
        <Link
          to="/reports"
          className="inline-flex items-center rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium text-brand hover:bg-panel-hover"
        >
          Báo cáo kiểm thử
        </Link>
      </div>
      <div className="space-y-5">
        {error && (
          <div role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </div>
        )}
        {info && (
          <div role="status" className="rounded-lg border border-up/40 bg-up/10 p-3 text-sm text-up">
            {info}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
          <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Collections ({collectionTotal})</h2>
              <button className={btn} type="button" onClick={newCollection}>
                <Plus size={16} /> Tạo mới
              </button>
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(searchDraft.trim());
                setPage(1);
              }}
            >
              <input
                aria-label="Tìm Collection"
                className={input}
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Tìm Collection..."
              />
              <button className={btn} type="submit">
                Tìm
              </button>
            </form>
            <label className="block text-xs text-muted">
              Lọc theo lịch sử chạy
              <select
                value={runState}
                onChange={(e) => {
                  setRunState(e.target.value);
                  setPage(1);
                }}
                className={`${input} mt-1`}
              >
                <option value="ALL">Tất cả</option>
                <option value="HAS_RUNS">Đã từng chạy</option>
                <option value="NEVER_RUN">Chưa chạy</option>
              </select>
            </label>
            {collections.length === 0 ? (
              <p className="text-sm text-muted">Chưa có Collection phù hợp.</p>
            ) : (
              collections.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => void selectCollection(c.id)}
                  className={`w-full rounded-lg border p-3 text-left text-sm ${currentId === c.id ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink hover:bg-panel-hover'}`}
                >
                  <span className="block font-semibold">{c.name}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {c.steps.length} API · {c._count?.runs ?? 0} lần chạy
                  </span>
                </button>
              ))
            )}
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Trang {page}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btn}
                  disabled={page === 1}
                  onClick={() => setPage((n) => n - 1)}
                >
                  Trước
                </button>
                <button
                  type="button"
                  className={btn}
                  disabled={page * 20 >= collectionTotal}
                  onClick={() => setPage((n) => n + 1)}
                >
                  Tiếp
                </button>
              </div>
            </div>
          </section>
          <div className="space-y-4">
            {currentId || isNew ? (
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold text-ink">
                    {isNew ? 'Collection mới' : 'Chỉnh sửa Collection'}
                  </h2>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={btn}
                      disabled={busy || draft.name.trim().length < 2}
                      onClick={() => void save()}
                    >
                      <Save size={16} /> Lưu
                    </button>
                    {!isNew && (
                      <button
                        type="button"
                        className={btn}
                        disabled={busy || active}
                        onClick={() => setDeleteOpen(true)}
                      >
                        <Trash2 size={16} /> Xóa
                      </button>
                    )}
                  </div>
                </div>
                <label className="block text-sm text-muted">
                  Tên Collection
                  <input
                    className={`${input} mt-1`}
                    maxLength={120}
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ví dụ: Smoke Test API"
                  />
                </label>
                <label className="block text-sm text-muted">
                  Mô tả
                  <textarea
                    className={`${input} mt-1`}
                    maxLength={500}
                    rows={2}
                    value={draft.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                  />
                </label>
                <label className="flex gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={draft.stopOnFailure}
                    onChange={(e) => setDraft((p) => ({ ...p, stopOnFailure: e.target.checked }))}
                  />{' '}
                  Dừng sau bước thất bại
                </label>
                <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
                  Môi trường chạy (áp dụng cho lượt chạy mới)
                  <select
                    className={input}
                    aria-label="Môi trường chạy"
                    value={selectedEnvironment}
                    disabled={busy || active}
                    onChange={(e) => setSelectedEnvironment(e.target.value)}
                  >
                    <option value="">Không sử dụng Environment</option>
                    {environments.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface/50 p-2 text-xs text-muted">
                  <span>Environment (không bắt buộc):</span>
                  <button
                    type="button"
                    className={btn}
                    onClick={() => {
                      setQuickError('');
                      setQuickVariableOpen(true);
                    }}
                  >
                    + Thêm biến tại đây
                  </button>
                  <Link
                    to={
                      selectedEnvironment
                        ? '/environments?environmentId=' +
                          encodeURIComponent(selectedEnvironment) +
                          '&returnTo=testing'
                        : '/environments?returnTo=testing'
                    }
                    onClick={stashDraft}
                    className="font-medium text-brand hover:text-ink"
                  >
                    Quản lý Environments
                  </Link>
                  <span className="ml-auto">
                    Biến từ response chỉ có hiệu lực trong lượt chạy, không cần tạo trong Environment.
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-ink">Thứ tự kiểm thử ({draft.steps.length}/30)</h3>
                {draft.steps.length > 0 && <WorkflowPreview steps={draft.steps} />}
                {draft.steps.length === 0 && (
                  <p className="text-sm text-muted">
                    Chưa có API nào. Hãy thêm API từ thư viện bên dưới để xây dựng bộ kiểm thử.
                  </p>
                )}
                {draft.steps.map((s, i) => (
                  <div key={s.requestId} className="rounded-lg border border-line p-3 space-y-3 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-muted">{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-ink">
                        {s.name || known.get(s.requestId)?.name || 'API Request'}
                      </span>
                      <button
                        className={btn}
                        type="button"
                        aria-label="Chuyển lên"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className={btn}
                        type="button"
                        aria-label="Chuyển xuống"
                        disabled={i === draft.steps.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        className={btn}
                        type="button"
                        aria-label="Bỏ bước"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            steps: p.steps.filter((x) => x.requestId !== s.requestId),
                          }))
                        }
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <WorkflowStepSettings
                      step={s}
                      method={s.method}
                      previousVariables={[
                        ...new Set([
                          ...environmentVariables.map((v) => v.name),
                          ...draft.steps
                            .slice(0, i)
                            .flatMap((x) => (x.extractRules || []).map((v) => v.name).filter(Boolean)),
                        ]),
                      ]}
                      onChange={(workflowPolicy) =>
                        setDraft((p) => ({
                          ...p,
                          steps: p.steps.map((x, k) => (k === i ? { ...x, workflowPolicy } : x)),
                        }))
                      }
                    />
                    <details className="group border-t border-line pt-2" open={i === 0}>
                      <summary className="mb-2 cursor-pointer select-none text-xs font-medium text-brand">
                        Cấu hình URL và biến trích xuất
                      </summary>
                      <div className="space-y-2">
                        <label className="block text-xs text-muted">
                          URL template (tùy chọn; thay URL của request chỉ trong lần chạy)
                          <input
                            className={input}
                            value={s.urlTemplate || ''}
                            placeholder="{{baseUrl}}/users/{{userId}}"
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                steps: p.steps.map((x, k) =>
                                  k === i ? { ...x, urlTemplate: e.target.value } : x,
                                ),
                              }))
                            }
                          />
                        </label>
                        {selectedEnvironment && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                            <span>Biến Environment:</span>
                            {environmentVariables.length ? (
                              environmentVariables.map((v) => (
                                <button
                                  key={v.name}
                                  type="button"
                                  title={'Chèn {{' + v.name + '}} vào cuối URL template'}
                                  className="rounded-md border border-brand/30 bg-brand/10 px-2 py-1 font-mono text-brand hover:bg-brand/20"
                                  onClick={() => insertEnvironmentVariable(i, v.name)}
                                >
                                  {'{{' + v.name + '}}'}
                                </button>
                              ))
                            ) : (
                              <span>Chưa có biến nào.</span>
                            )}
                          </div>
                        )}
                        {draft.steps
                          .slice(0, i)
                          .some((prev) => (prev.extractRules || []).some((rule) => rule.name)) && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                            <span>Biến từ bước trước:</span>
                            {[
                              ...new Set(
                                draft.steps
                                  .slice(0, i)
                                  .flatMap((prev) =>
                                    (prev.extractRules || []).map((rule) => rule.name).filter(Boolean),
                                  ),
                              ),
                            ].map((name) => (
                              <button
                                key={name}
                                type="button"
                                className="rounded-md border border-brand/30 bg-brand/10 px-2 py-1 font-mono text-brand"
                                title={'Chèn {{' + name + '}} vào URL'}
                                onClick={() => insertEnvironmentVariable(i, name)}
                              >
                                {'{{' + name + '}}'}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted">Trích xuất JSON response (tối đa 5 biến)</span>
                          <button
                            type="button"
                            className={btn}
                            disabled={(s.extractRules || []).length >= 5}
                            onClick={() =>
                              updateExtractRules(i, [...(s.extractRules || []), { name: '', path: '' }])
                            }
                          >
                            <Plus size={14} /> Thêm biến
                          </button>
                        </div>
                        {(s.extractRules || []).map((rule, j) => (
                          <div key={j} className="flex flex-wrap gap-2">
                            <input
                              aria-label="Tên biến trích xuất"
                              className={input}
                              placeholder="Tên biến: token"
                              value={rule.name}
                              onChange={(e) =>
                                updateExtractRules(
                                  i,
                                  s.extractRules.map((r, k) =>
                                    k === j ? { ...r, name: e.target.value } : r,
                                  ),
                                )
                              }
                            />
                            <input
                              aria-label="Đường dẫn JSON"
                              className={input}
                              placeholder="JSON path: data.token"
                              value={rule.path}
                              onChange={(e) =>
                                updateExtractRules(
                                  i,
                                  s.extractRules.map((r, k) =>
                                    k === j ? { ...r, path: e.target.value } : r,
                                  ),
                                )
                              }
                            />
                            <button
                              type="button"
                              className={btn}
                              aria-label="Bỏ biến trích xuất"
                              onClick={() =>
                                updateExtractRules(
                                  i,
                                  s.extractRules.filter((_, k) => k !== j),
                                )
                              }
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </details>
                  </div>
                ))}
                <div className="rounded-lg border border-line bg-surface p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">Thêm API từ thư viện</h3>
                    <Link
                      to={
                        '/requests' +
                        (libraryWorkspaceId
                          ? '?workspaceId=' +
                            encodeURIComponent(libraryWorkspaceId) +
                            (libraryProjectId ? '&projectId=' + encodeURIComponent(libraryProjectId) : '')
                          : '')
                      }
                      onClick={stashDraft}
                      className="rounded-lg border border-line px-3 py-2 text-xs font-medium text-brand hover:bg-panel-hover"
                    >
                      Tạo / quản lý API Request
                    </Link>
                  </div>
                  <div className="mb-3 grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-xs text-muted">
                      Workspace
                      <select
                        className={input + ' w-full'}
                        value={libraryWorkspaceId}
                        onChange={(e) => {
                          setLibraryWorkspaceId(e.target.value);
                          setLibraryProjectId('');
                          setCatalogPage(1);
                        }}
                      >
                        <option value="">Tất cả Workspace</option>
                        {workspaceOptions.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs text-muted">
                      Project
                      <select
                        className={input + ' w-full'}
                        disabled={!libraryWorkspaceId}
                        value={libraryProjectId}
                        onChange={(e) => {
                          setLibraryProjectId(e.target.value);
                          setCatalogPage(1);
                        }}
                      >
                        <option value="">Tất cả Project</option>
                        {projectOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <input
                    className={input}
                    value={catalogSearch}
                    onChange={(e) => {
                      setCatalogSearch(e.target.value);
                      setCatalogPage(1);
                    }}
                    placeholder="Tìm tên API..."
                  />
                  <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                    {catalog.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg p-2 hover:bg-panel-hover"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm text-ink">{item.name}</p>
                          <p className="text-xs text-muted">
                            {item.method} · {item.project?.name}
                          </p>
                        </div>
                        <button
                          type="button"
                          className={btn}
                          disabled={isSelected(item.id) || draft.steps.length >= 30}
                          onClick={() => addRequest(item)}
                        >
                          {isSelected(item.id) ? 'Đã thêm' : 'Thêm'}
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted">
                    <span>Trang {catalogPage}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className={btn}
                        disabled={catalogPage === 1}
                        onClick={() => setCatalogPage((n) => n - 1)}
                      >
                        Trước
                      </button>
                      <button
                        type="button"
                        className={btn}
                        disabled={!catalogMore}
                        onClick={() => setCatalogPage((n) => n + 1)}
                      >
                        Tiếp
                      </button>
                    </div>
                  </div>
                </div>
                {!isNew && draft.steps.some((s) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(s.method)) && (
                  <div
                    role="note"
                    className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-ink"
                  >
                    <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                    <p>
                      <span className="font-semibold">Lưu ý:</span> Collection có request POST, PUT, PATCH
                      hoặc DELETE có thể thay đổi dữ liệu trên API đích. Hãy kiểm tra trước khi chạy.
                    </p>
                  </div>
                )}
                {!isNew && (
                  <div className="space-y-3 border-t border-line pt-3">
                    {draft.steps.length === 0 && (
                      <div
                        role="note"
                        className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
                      >
                        <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <p>Chưa có API kiểm thử. Vui lòng thêm ít nhất một API để bắt đầu.</p>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                        disabled={busy || active || dirty || draft.steps.length === 0}
                        onClick={() => void start()}
                      >
                        <Play size={16} /> Chạy Collection / Chạy lại
                      </button>
                      <p className="text-xs text-muted">
                        {dirty
                          ? 'Có thay đổi chưa lưu. Lưu trước khi chạy.'
                          : 'Lần chạy mới sử dụng cấu hình đã lưu.'}
                      </p>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
                Chọn Collection bên trái hoặc tạo mới.
              </section>
            )}
            {run && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {active && (
                    <button
                      className={btn}
                      type="button"
                      disabled={busy || run.cancelRequested}
                      onClick={() => void cancel()}
                    >
                      <StopCircle size={16} /> {run.cancelRequested ? 'Đang hủy...' : 'Hủy lượt chạy'}
                    </button>
                  )}
                  <button
                    className={btn}
                    type="button"
                    disabled={busy || active}
                    onClick={() => void exportReport('json')}
                  >
                    <Download size={16} /> JSON
                  </button>
                  <button
                    className={btn}
                    type="button"
                    disabled={busy || active}
                    onClick={() => void exportReport('csv')}
                  >
                    <Download size={16} /> CSV
                  </button>
                </div>
                <RunSummary run={run} />
              </div>
            )}
            {currentId && !isNew && (
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <h3 className="font-semibold text-ink">Lịch sử chạy ({runTotal})</h3>
                {runs.length === 0 ? (
                  <p className="text-sm text-muted">Chưa có lần chạy.</p>
                ) : (
                  runs.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm"
                    >
                      <div>
                        <p className="text-ink">{stamp(r.createdAt)}</p>
                        <p className="text-xs text-muted">
                          {statuses[r.status]} · PASS {r.summary.passed} / FAIL {r.summary.failed}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-xs text-muted">
                          <input
                            type="checkbox"
                            checked={compareIds.includes(r.id)}
                            onChange={(e) =>
                              setCompareIds((p) =>
                                e.target.checked ? [...p.slice(-1), r.id] : p.filter((x) => x !== r.id),
                              )
                            }
                          />{' '}
                          So sánh
                        </label>
                        <button className={btn} type="button" onClick={() => void viewRun(r.id)}>
                          Chi tiết
                        </button>
                      </div>
                    </div>
                  ))
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted">Trang {runPage}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={btn}
                      disabled={runPage === 1}
                      onClick={() => setRunPage((x) => x - 1)}
                    >
                      Trước
                    </button>
                    <button
                      type="button"
                      className={btn}
                      disabled={runPage * 20 >= runTotal}
                      onClick={() => setRunPage((x) => x + 1)}
                    >
                      Tiếp
                    </button>
                  </div>
                  <button
                    type="button"
                    className={btn}
                    disabled={compareIds.length !== 2 || busy}
                    onClick={() => void compare()}
                  >
                    <GitCompareArrows size={16} /> So sánh 2 lượt
                  </button>
                </div>
                {comparison && (
                  <div className="rounded-lg border border-line bg-surface p-3 text-sm text-ink">
                    <p className="font-semibold">Chênh lệch (lượt 2 so với lượt 1)</p>
                    <p>
                      PASS: {comparison.delta.passed >= 0 ? '+' : ''}
                      {comparison.delta.passed} · FAIL: {comparison.delta.failed >= 0 ? '+' : ''}
                      {comparison.delta.failed} · Tổng độ trễ:{' '}
                      {comparison.delta.totalLatencyMs >= 0 ? '+' : ''}
                      {comparison.delta.totalLatencyMs} ms
                    </p>
                    <div className="mt-3 space-y-1">
                      {comparison.steps?.map((s) => (
                        <p key={s.position} className="text-xs text-muted">
                          {s.position + 1}. {s.name}: {statuses[s.before] || s.before} →{' '}
                          {statuses[s.after] || s.after} · {s.beforeMs ?? '—'} → {s.afterMs ?? '—'} ms
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
      {quickVariableOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !quickBusy) setQuickVariableOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-env-title"
            className="w-full max-w-lg space-y-4 rounded-xl border border-line bg-panel p-5 text-ink shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="quick-env-title" className="text-lg font-semibold">
                Thêm biến Environment
              </h2>
              <button
                type="button"
                className={btn}
                onClick={() => setQuickVariableOpen(false)}
                disabled={quickBusy}
              >
                Đóng
              </button>
            </div>
            <p className="text-sm text-muted">
              Biến được lưu vào Environment và có thể dùng trong Collection hiện tại. Nội dung đang soạn không
              bị mất.
            </p>
            <form className="space-y-3" onSubmit={saveQuickVariable}>
              {!selectedEnvironment && (
                <label className="block text-sm text-muted">
                  Tên Environment mới
                  <input
                    className={input + ' mt-1 w-full'}
                    required
                    minLength={2}
                    maxLength={80}
                    value={quickEnvName}
                    onChange={(e) => setQuickEnvName(e.target.value)}
                    placeholder="Development"
                  />
                </label>
              )}
              <label className="block text-sm text-muted">
                Tên biến
                <input
                  className={input + ' mt-1 w-full font-mono'}
                  required
                  maxLength={64}
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="baseUrl"
                />
              </label>
              <label className="block text-sm text-muted">
                Giá trị
                <input
                  className={input + ' mt-1 w-full'}
                  type={quickSecret ? 'password' : 'text'}
                  autoComplete="off"
                  required
                  maxLength={4096}
                  value={quickValue}
                  onChange={(e) => setQuickValue(e.target.value)}
                  placeholder="https://api.example.com"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-muted">
                <input
                  type="checkbox"
                  checked={quickSecret}
                  onChange={(e) => setQuickSecret(e.target.checked)}
                />{' '}
                Biến bí mật
              </label>
              {quickError && (
                <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
                  {quickError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className={btn}
                  disabled={quickBusy}
                  onClick={() => setQuickVariableOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  disabled={quickBusy}
                >
                  {quickBusy ? 'Đang lưu...' : 'Lưu biến'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      <ActionDialog
        open={deleteOpen}
        title="Xóa Collection?"
        description="Collection và toàn bộ lịch sử chạy sẽ bị xóa vĩnh viễn. Thao tác không thể hoàn tác."
        danger
        confirmLabel="Xóa Collection"
        busy={busy}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void destroy()}
      />
    </>
  );
}
