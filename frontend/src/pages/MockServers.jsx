import { controlClasses } from '../components/ui/controlStyles';
import {
  methods,
  failureCodes,
  fresh,
  fromEndpoint,
  stamp,
  fmtEndpoint,
  formatError,
  parseJsonObject,
  isIntIn,
  samplePath,
  getUrl,
  tag,
} from '../lib/mockServerForm';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Plus,
  Save,
  Trash2,
  Play,
  RefreshCw,
  ServerCog,
  Sparkles,
  ExternalLink,
  Download,
  X,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import ActionDialog from '../components/ui/ActionDialog';
import { useAuth } from '../contexts/AuthContext';
import { createMockServersApi, MOCK_BASE } from '../services/mockServersApi';
import { createRequestApi, requestStudioPath } from '../services/requestApi';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';

const control = controlClasses.mock.input;
const button = controlClasses.mock.button;
const primary = controlClasses.mock.primary;
export default function MockServers() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createMockServersApi(apiFetch), [apiFetch]);
  const requests = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [servers, setServers] = useState([]),
    [selectedId, setSelectedId] = useState(''),
    [server, setServer] = useState(null);
  const [creating, setCreating] = useState(false),
    [newName, setNewName] = useState(''),
    [newDesc, setNewDesc] = useState('');
  const [endpoints, setEndpoints] = useState([]),
    [endpointId, setEndpointId] = useState(''),
    [draft, setDraft] = useState(fresh);
  const [tab, setTab] = useState('endpoints'),
    [logs, setLogs] = useState([]),
    [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [deleteDialog, setDeleteDialog] = useState(null);
  const [previewMethod, setPreviewMethod] = useState('GET'),
    [previewPath, setPreviewPath] = useState('/orders/1');
  const [previewQuery, setPreviewQuery] = useState(''),
    [previewHeaders, setPreviewHeaders] = useState('{}'),
    [previewBody, setPreviewBody] = useState('');
  const [previewResult, setPreviewResult] = useState(null);
  const [description, setDescription] = useState(''),
    [proposals, setProposals] = useState([]),
    [selectedProposals, setSelectedProposals] = useState([]),
    [aiModel, setAiModel] = useState('');
  const [workspaces, setWorkspaces] = useState([]),
    [projects, setProjects] = useState([]),
    [workspaceId, setWorkspaceId] = useState(''),
    [projectId, setProjectId] = useState(''),
    [linked, setLinked] = useState(null);
  const [loading, setLoading] = useState(true);
  const notify = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (e) => {
    setError(formatError(e));
    setNotice('');
  };
  const refreshServers = useCallback(async () => {
    const data = await api.list();
    setServers(data);
    return data;
  }, [api]);
  const syncEndpoints = useCallback(
    (items) => {
      setEndpoints(items);
      setServers((previous) =>
        previous.map((item) =>
          item.id === selectedId ? { ...item, _count: { ...item._count, endpoints: items.length } } : item,
        ),
      );
    },
    [selectedId],
  );
  const refreshDetail = useCallback(
    async (id) => {
      const [item, list, history] = await Promise.all([api.get(id), api.endpoints(id), api.logs(id)]);
      setServer(item);
      setEndpoints(list);
      setLogs(history);
      return list;
    },
    [api],
  );
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const all = await api.list();
        if (!active) return;
        setServers(all);
        setSelectedId((prev) => prev || all[0]?.id || '');
      } catch (e) {
        if (active) fail(e);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    if (!selectedId) {
      setServer(null);
      setEndpoints([]);
      setLogs([]);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const [s, e, l] = await Promise.all([
          api.get(selectedId),
          api.endpoints(selectedId),
          api.logs(selectedId),
        ]);
        if (!alive) return;
        setServer(s);
        setEndpoints(e);
        setLogs(l);
        setEndpointId('');
        setDraft(fresh());
        setPreviewResult(null);
        setLinked(null);
      } catch (err) {
        if (alive) fail(err);
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, selectedId]);
  useEffect(() => {
    let alive = true;
    void workspaceApi
      .list()
      .then((data) => {
        if (alive) setWorkspaces(Array.isArray(data) ? data : data?.items || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workspaceApi]);
  useEffect(() => {
    if (!workspaceId) {
      setProjects([]);
      setProjectId('');
      return;
    }
    let alive = true;
    void projectApi
      .list(workspaceId)
      .then((data) => {
        if (alive) setProjects(Array.isArray(data) ? data : data?.items || []);
      })
      .catch(() => {
        if (alive) setProjects([]);
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, projectApi]);
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      return await fn();
    } catch (e) {
      fail(e);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const addServer = () =>
    run(async () => {
      const created = await api.create({ name: newName.trim(), description: newDesc.trim() });
      await refreshServers();
      setSelectedId(created.id);
      setNewName('');
      setNewDesc('');
      setCreating(false);
      notify('Đã tạo Mock Server.');
    });
  const saveServer = () =>
    run(async () => {
      if (!server) return;
      const s = await api.update(selectedId, {
        name: server.name.trim(),
        description: server.description.trim(),
        isEnabled: server.isEnabled,
        scenarioState: server.scenarioState.trim(),
      });
      setServer(s);
      await refreshServers();
      notify('Đã lưu cấu hình Mock Server.');
    });
  const removeServer = () =>
    run(async () => {
      await api.remove(selectedId, server.name);
      const all = await refreshServers();
      setSelectedId(all.find((x) => x.id !== selectedId)?.id || '');
      setDeleteDialog(null);
      notify('Đã xóa Mock Server.');
    });
  const pickEndpoint = (e) => {
    setEndpointId(e.id);
    setDraft(fromEndpoint(e));
    setPreviewResult(null);
  };
  const startNewEndpoint = () => {
    setEndpointId('');
    setDraft(fresh());
  };
  const setField = (key, value) => setDraft((prev) => ({ ...prev, [key]: value }));
  const saveEndpoint = () =>
    run(async () => {
      if (!draft.name.trim() || draft.name.trim().length < 2)
        throw Error('Nhập tên Endpoint (ít nhất 2 ký tự).');
      if (!draft.pathPattern.startsWith('/')) throw Error('Đường dẫn phải bắt đầu bằng /.');
      if (
        !isIntIn(draft.priority, 0, 100) ||
        !isIntIn(draft.statusCode, 100, 599) ||
        !isIntIn(draft.delayMs, 0, 10000)
      )
        throw Error('Kiểm tra lại Priority, HTTP Status và Delay.');
      const body = JSON.parse(draft.responseBody);
      if (!body || typeof body !== 'object') throw Error('Response JSON phải là object hoặc array.');
      const headers = parseJsonObject(draft.responseHeaders, 'Response Headers');
      const saved = await api.saveEndpoint(
        selectedId,
        {
          name: draft.name.trim(),
          method: draft.method,
          pathPattern: draft.pathPattern.trim(),
          priority: Number(draft.priority),
          matchRules: draft.matchRules,
          requireState: draft.requireState.trim() || null,
          setState: draft.setState.trim() || null,
          statusCode: Number(draft.statusCode),
          responseHeaders: headers,
          responseBody: body,
          delayMs: Number(draft.delayMs),
          fault: draft.fault || null,
          isEnabled: draft.isEnabled,
        },
        endpointId || undefined,
      );
      const updated = await api.endpoints(selectedId);
      syncEndpoints(updated);
      setEndpointId(saved.id);
      setDraft(fromEndpoint(saved));
      setPreviewMethod(saved.method);
      setPreviewPath(samplePath(saved.pathPattern));
      setTab('endpoints');
      notify('Đã lưu Mock Endpoint.');
    });
  const removeEndpoint = () =>
    run(async () => {
      await api.removeEndpoint(selectedId, deleteDialog.endpointId);
      const list = await api.endpoints(selectedId);
      syncEndpoints(list);
      startNewEndpoint();
      setDeleteDialog(null);
      notify('Đã xóa Mock Endpoint.');
    });
  const addRule = () =>
    setDraft((prev) => ({
      ...prev,
      matchRules: [...prev.matchRules, { source: 'QUERY', key: 'page', operator: 'EQ', value: '1' }],
    }));
  const setRule = (idx, key, val) =>
    setDraft((prev) => ({
      ...prev,
      matchRules: prev.matchRules.map((r, i) => (i === idx ? { ...r, [key]: val } : r)),
    }));
  const removeRule = (idx) =>
    setDraft((prev) => ({ ...prev, matchRules: prev.matchRules.filter((_, i) => i !== idx) }));
  const preview = () =>
    run(async () => {
      const headers = parseJsonObject(previewHeaders, 'Request Headers');
      const result = await api.preview(selectedId, {
        method: previewMethod,
        path: previewPath,
        query: previewQuery,
        headers,
        body: previewBody || null,
      });
      setPreviewResult(result);
      setLogs(await api.logs(selectedId));
      setServer(await api.get(selectedId));
      notify('Đã thực thi request nội bộ.');
    });
  const linkRequest = () =>
    run(async () => {
      if (!workspaceId || !projectId || !endpointId)
        throw Error('Chọn Workspace, Project và lưu Endpoint trước.');
      const e = endpoints.find((x) => x.id === endpointId);
      if (!e) throw Error('Endpoint chưa được lưu.');
      const data = {
        name: `Mock · ${e.name}`.slice(0, 150),
        method: e.method,
        url: getUrl(selectedId, e.pathPattern),
        headers: { accept: 'application/json' },
        ...(['POST', 'PUT', 'PATCH'].includes(e.method) ? { body: '{}' } : {}),
      };
      const created = await requests.create(workspaceId, projectId, data);
      setLinked({ url: requestStudioPath(workspaceId, projectId, created.id), name: data.name });
      notify('Đã tạo API Request. Có thể thêm Request này vào Collection trong Testing Center.');
    });
  const generate = () =>
    run(async () => {
      const data = await api.generate(description);
      setAiModel(data.model);
      setProposals(data.endpoints || []);
      setSelectedProposals((data.endpoints || []).map((_, i) => i));
      notify('Đã nhận đề xuất AI. Kiểm tra trước khi lưu.');
    });
  const saveProposals = () =>
    run(async () => {
      if (!selectedProposals.length) throw Error('Chưa chọn Endpoint để lưu.');
      const existing = await api.endpoints(selectedId);
      if (existing.length + selectedProposals.length > 60) throw Error('Vượt giới hạn 60 Endpoint.');
      let count = 0;
      for (const i of selectedProposals) {
        const e = proposals[i];
        await api.saveEndpoint(selectedId, {
          name: e.name,
          method: e.method,
          pathPattern: e.pathPattern,
          priority: 0,
          matchRules: [],
          requireState: null,
          setState: null,
          statusCode: e.statusCode,
          responseHeaders: {},
          responseBody: e.responseBody,
          delayMs: 0,
          fault: null,
          isEnabled: true,
        });
        count++;
      }
      syncEndpoints(await api.endpoints(selectedId));
      setProposals([]);
      setSelectedProposals([]);
      setTab('endpoints');
      notify(`Đã lưu ${count} Mock Endpoint từ đề xuất AI.`);
    });
  const exportBlueprint = () => {
    if (!server) return;
    const data = {
      format: 'api-monitor-mock-v4.2',
      name: server.name,
      description: server.description,
      scenarioState: server.scenarioState,
      endpoints: endpoints.map(
        ({
          name,
          method,
          pathPattern,
          priority,
          matchRules,
          requireState,
          setState,
          statusCode,
          responseHeaders,
          responseBody,
          delayMs,
          fault,
          isEnabled,
        }) => ({
          name,
          method,
          pathPattern,
          priority,
          matchRules,
          requireState,
          setState,
          statusCode,
          responseHeaders,
          responseBody,
          delayMs,
          fault,
          isEnabled,
        }),
      ),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mock-server-blueprint.json';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <PageHeader
        title="Mock Servers"
        description="Tạo API giả, mô phỏng kịch bản và kiểm thử trực tiếp trong API Monitor"
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-xs text-muted">
          Mock URL là địa chỉ ảo chỉ chạy bên trong API Monitor, không truy cập trực tiếp được từ trình duyệt
          hoặc ứng dụng ngoài. SSRF Guard của API thật vẫn được giữ nguyên.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link to="/testing" className={button}>
            <ExternalLink size={15} /> Testing Center
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mb-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300"
        >
          {notice}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(230px,0.75fr)_minmax(0,2fr)]">
        <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-ink">Mock Servers ({servers.length})</h2>
            <button className={button} onClick={() => setCreating((v) => !v)} disabled={busy} type="button">
              <Plus size={15} /> Tạo mới
            </button>
          </div>
          {creating && (
            <form
              className="space-y-2 rounded-lg border border-line bg-surface/50 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void addServer();
              }}
            >
              <label className="block text-xs text-muted">
                Tên Mock Server
                <input
                  className={`${control} mt-1`}
                  required
                  minLength={2}
                  maxLength={100}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Order Service"
                />
              </label>
              <label className="block text-xs text-muted">
                Mô tả
                <textarea
                  className={`${control} mt-1`}
                  rows={2}
                  maxLength={500}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                />
              </label>
              <button className={primary} disabled={busy || newName.trim().length < 2} type="submit">
                Lưu Mock Server
              </button>
            </form>
          )}
          {loading ? (
            <p className="text-sm text-muted">Đang tải...</p>
          ) : servers.length === 0 ? (
            <p className="text-sm text-muted">Chưa có Mock Server. Chọn Tạo mới để bắt đầu.</p>
          ) : (
            servers.map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                type="button"
                className={`w-full rounded-lg border px-3 py-3 text-left transition-colors ${selectedId === s.id ? 'border-brand bg-brand/10' : 'border-line bg-surface/30 hover:bg-panel-hover'}`}
              >
                <span className="flex items-center gap-2">
                  <ServerCog size={16} className={s.isEnabled ? 'text-brand' : 'text-muted'} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{s.name}</span>
                </span>
                <span className="mt-1 block text-xs text-muted">
                  {s._count?.endpoints ?? 0} Endpoint · {s.isEnabled ? 'Đang bật' : 'Đã tắt'}
                </span>
              </button>
            ))
          )}
        </section>
        {!server ? (
          <section className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
            Chọn một Mock Server hoặc tạo mới.
          </section>
        ) : (
          <div className="min-w-0 space-y-4">
            <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-ink">Cấu hình Mock Server</h2>
                <div className="flex flex-wrap gap-2">
                  <button className={button} disabled={busy} type="button" onClick={exportBlueprint}>
                    <Download size={15} /> Xuất JSON
                  </button>
                  <button
                    className={button}
                    disabled={busy}
                    type="button"
                    onClick={() => setDeleteDialog({ kind: 'server' })}
                  >
                    <Trash2 size={15} /> Xóa
                  </button>
                  <button className={primary} disabled={busy} type="button" onClick={() => void saveServer()}>
                    <Save size={15} /> Lưu
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-muted">
                  Tên Server
                  <input
                    className={`${control} mt-1`}
                    maxLength={100}
                    value={server.name}
                    onChange={(e) => setServer((p) => ({ ...p, name: e.target.value }))}
                  />
                </label>
                <label className="block text-xs text-muted">
                  Trạng thái kịch bản (State)
                  <input
                    className={`${control} mt-1 font-mono`}
                    maxLength={40}
                    value={server.scenarioState}
                    onChange={(e) => setServer((p) => ({ ...p, scenarioState: e.target.value }))}
                    placeholder="START"
                  />
                </label>
              </div>
              <label className="block text-xs text-muted">
                Mô tả
                <textarea
                  rows={2}
                  className={`${control} mt-1`}
                  maxLength={500}
                  value={server.description}
                  onChange={(e) => setServer((p) => ({ ...p, description: e.target.value }))}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={server.isEnabled}
                  onChange={(e) => setServer((p) => ({ ...p, isEnabled: e.target.checked }))}
                />{' '}
                Bật Mock Server
              </label>
            </section>
            <div className="flex flex-wrap gap-2 border-b border-line pb-2">
              {[
                ['endpoints', 'Endpoints'],
                ['preview', 'Preview & Testing'],
                ['logs', 'Request Logs'],
                ['ai', 'AI Generator'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${tab === key ? 'bg-brand/20 text-brand' : 'text-muted hover:bg-panel-hover hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'endpoints' && (
              <section className="space-y-4 rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-ink">Mock Endpoints ({endpoints.length}/60)</h3>
                  <button className={button} type="button" onClick={startNewEndpoint}>
                    <Plus size={15} /> Thêm Endpoint
                  </button>
                </div>
                {endpoints.length > 0 && (
                  <div className="grid max-h-60 gap-2 overflow-auto sm:grid-cols-2">
                    {endpoints.map((e) => (
                      <button
                        type="button"
                        key={e.id}
                        onClick={() => pickEndpoint(e)}
                        className={`rounded-lg border p-3 text-left ${endpointId === e.id ? 'border-brand bg-brand/10' : 'border-line bg-surface/30 hover:bg-panel-hover'}`}
                      >
                        <span className="block truncate text-sm font-semibold text-ink">
                          {fmtEndpoint(e)}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {e.name} · HTTP {e.statusCode} · Ưu tiên {e.priority}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="border-t border-line pt-3">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-ink">
                      {endpointId ? 'Chỉnh sửa Endpoint' : 'Tạo Endpoint'}
                    </h4>
                    {endpointId && (
                      <button
                        type="button"
                        className={button}
                        onClick={() => setDeleteDialog({ kind: 'endpoint', endpointId })}
                      >
                        <Trash2 size={14} /> Xóa Endpoint
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs text-muted">
                      Tên Endpoint
                      <input
                        className={`${control} mt-1`}
                        value={draft.name}
                        maxLength={100}
                        onChange={(e) => setField('name', e.target.value)}
                        placeholder="GET Order"
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Method
                      <select
                        className={`${control} mt-1`}
                        value={draft.method}
                        onChange={(e) => setField('method', e.target.value)}
                      >
                        {methods.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs text-muted">
                      Path Pattern
                      <input
                        className={`${control} mt-1 font-mono`}
                        value={draft.pathPattern}
                        onChange={(e) => setField('pathPattern', e.target.value)}
                        placeholder="/orders/:id"
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      HTTP Status
                      <input
                        className={`${control} mt-1`}
                        type="number"
                        min="100"
                        max="599"
                        value={draft.statusCode}
                        onChange={(e) => setField('statusCode', e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Priority (0–100)
                      <input
                        className={`${control} mt-1`}
                        type="number"
                        min="0"
                        max="100"
                        value={draft.priority}
                        onChange={(e) => setField('priority', e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Delay (ms, 0–10000)
                      <input
                        className={`${control} mt-1`}
                        type="number"
                        min="0"
                        max="10000"
                        value={draft.delayMs}
                        onChange={(e) => setField('delayMs', e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Yêu cầu State (tùy chọn)
                      <input
                        className={`${control} mt-1 font-mono`}
                        value={draft.requireState}
                        onChange={(e) => setField('requireState', e.target.value)}
                        placeholder="START"
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Chuyển sang State (tùy chọn)
                      <input
                        className={`${control} mt-1 font-mono`}
                        value={draft.setState}
                        onChange={(e) => setField('setState', e.target.value)}
                        placeholder="AUTHENTICATED"
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Mô phỏng lỗi
                      <select
                        className={`${control} mt-1`}
                        value={draft.fault}
                        onChange={(e) => setField('fault', e.target.value)}
                      >
                        <option value="">Không mô phỏng</option>
                        <option value="TIMEOUT">TIMEOUT</option>
                        <option value="NETWORK">NETWORK_ERROR</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 self-end pb-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={draft.isEnabled}
                        onChange={(e) => setField('isEnabled', e.target.checked)}
                      />{' '}
                      Bật Endpoint
                    </label>
                  </div>
                  <div className="mt-4 space-y-2 rounded-lg border border-line bg-surface/30 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-sm font-semibold text-ink">Request Matching</h5>
                      <button
                        className={button}
                        disabled={draft.matchRules.length >= 8}
                        type="button"
                        onClick={addRule}
                      >
                        <Plus size={14} /> Điều kiện
                      </button>
                    </div>
                    <p className="text-xs text-muted">
                      Đáp ứng tất cả điều kiện; Endpoint ưu tiên cao được kiểm tra trước. Nếu không khớp, Mock
                      trả 404.
                    </p>
                    {draft.matchRules.map((r, i) => (
                      <div
                        key={i}
                        className="grid gap-2 rounded-lg border border-line p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
                      >
                        <select
                          aria-label="Nguồn điều kiện"
                          className={control}
                          value={r.source}
                          onChange={(e) => setRule(i, 'source', e.target.value)}
                        >
                          {['QUERY', 'HEADER', 'BODY', 'PATH'].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                        <input
                          aria-label="Tên trường"
                          className={control}
                          value={r.key}
                          onChange={(e) => setRule(i, 'key', e.target.value)}
                          placeholder="page"
                        />
                        <select
                          aria-label="Toán tử"
                          className={control}
                          value={r.operator}
                          onChange={(e) => setRule(i, 'operator', e.target.value)}
                        >
                          {['EQ', 'NEQ', 'EXISTS', 'CONTAINS'].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                        <input
                          aria-label="Giá trị điều kiện"
                          className={control}
                          value={r.value}
                          onChange={(e) => setRule(i, 'value', e.target.value)}
                          placeholder="1"
                          disabled={r.operator === 'EXISTS'}
                        />
                        <button
                          className={button}
                          type="button"
                          aria-label="Xóa điều kiện"
                          onClick={() => removeRule(i)}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 grid gap-3">
                    <label className="block text-xs text-muted">
                      Response JSON (hỗ trợ {'{{uuid}}'}, {'{{now}}'}, {'{{params.id}}'}, {'{{query.page}}'},{' '}
                      {'{{body.field}}'}, {'{{state}}'})
                      <textarea
                        spellCheck={false}
                        rows={7}
                        className={`${control} mt-1 font-mono`}
                        value={draft.responseBody}
                        onChange={(e) => setField('responseBody', e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-muted">
                      Response Headers (JSON object)
                      <textarea
                        spellCheck={false}
                        rows={2}
                        className={`${control} mt-1 font-mono`}
                        value={draft.responseHeaders}
                        onChange={(e) => setField('responseHeaders', e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      className={primary}
                      disabled={busy}
                      onClick={() => void saveEndpoint()}
                      type="button"
                    >
                      <Save size={15} /> {endpointId ? 'Lưu thay đổi' : 'Lưu Endpoint'}
                    </button>
                    {endpointId && (
                      <button
                        className={button}
                        type="button"
                        onClick={() => {
                          setPreviewMethod(draft.method);
                          setPreviewPath(samplePath(draft.pathPattern));
                          setTab('preview');
                          setPreviewResult(null);
                        }}
                      >
                        <Play size={14} /> Test Endpoint
                      </button>
                    )}
                  </div>
                </div>
                {endpointId && (
                  <div className="space-y-3 border-t border-line pt-3">
                    <h4 className="font-semibold text-ink">Tạo API Request từ Mock Endpoint</h4>
                    <p className="break-all rounded-lg border border-line bg-surface/50 p-2 font-mono text-xs text-muted">
                      {getUrl(
                        selectedId,
                        endpoints.find((x) => x.id === endpointId)?.pathPattern || draft.pathPattern,
                      )}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-xs text-muted">
                        Workspace
                        <select
                          className={`${control} mt-1`}
                          value={workspaceId}
                          onChange={(e) => {
                            setWorkspaceId(e.target.value);
                            setProjectId('');
                          }}
                        >
                          <option value="">Chọn Workspace</option>
                          {workspaces.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs text-muted">
                        Project
                        <select
                          className={`${control} mt-1`}
                          value={projectId}
                          onChange={(e) => setProjectId(e.target.value)}
                          disabled={!workspaceId}
                        >
                          <option value="">Chọn Project</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <p className="text-xs text-muted">
                      Request được lưu vào Project đã chọn, sau đó có thể thêm vào Collection ở Testing
                      Center. URL Mock chỉ chạy trong API Monitor.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={button}
                        type="button"
                        onClick={() => void linkRequest()}
                        disabled={busy || !workspaceId || !projectId}
                      >
                        <Plus size={15} /> Tạo API Request
                      </button>
                      {linked && (
                        <Link className={button} to={linked.url}>
                          <ExternalLink size={15} /> Mở Request vừa tạo
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
            {tab === 'preview' && (
              <section className="space-y-4 rounded-xl border border-line bg-panel p-4">
                <h3 className="font-semibold text-ink">Preview & Testing</h3>
                <p className="text-xs text-muted">
                  Chạy request nội bộ để xem response và kiểm tra trạng thái; không gọi mạng bên ngoài.
                </p>
                <div className="grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)]">
                  <label className="block text-xs text-muted">
                    Method
                    <select
                      className={`${control} mt-1`}
                      value={previewMethod}
                      onChange={(e) => setPreviewMethod(e.target.value)}
                    >
                      {methods.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-muted">
                    Path
                    <input
                      className={`${control} mt-1 font-mono`}
                      value={previewPath}
                      onChange={(e) => setPreviewPath(e.target.value)}
                      placeholder="/orders/1"
                    />
                  </label>
                </div>
                <label className="block text-xs text-muted">
                  Query (không gồm dấu ?)
                  <input
                    className={`${control} mt-1 font-mono`}
                    value={previewQuery}
                    onChange={(e) => setPreviewQuery(e.target.value)}
                    placeholder="page=1"
                  />
                </label>
                <label className="block text-xs text-muted">
                  Request Headers (JSON object)
                  <textarea
                    className={`${control} mt-1 font-mono`}
                    rows={2}
                    value={previewHeaders}
                    onChange={(e) => setPreviewHeaders(e.target.value)}
                    spellCheck={false}
                  />
                </label>
                <label className="block text-xs text-muted">
                  Request Body (JSON, tùy chọn)
                  <textarea
                    className={`${control} mt-1 font-mono`}
                    rows={3}
                    value={previewBody}
                    onChange={(e) => setPreviewBody(e.target.value)}
                    spellCheck={false}
                    placeholder={'{"item":"book"}'}
                  />
                </label>
                <button className={primary} type="button" disabled={busy} onClick={() => void preview()}>
                  <Play size={15} /> Gửi Request
                </button>
                {previewResult && (
                  <div className="space-y-2 rounded-lg border border-line bg-surface/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-ink">Response</h4>
                      <span className={`text-sm font-semibold ${tag(previewResult.statusCode)}`}>
                        HTTP {previewResult.statusCode ?? '—'} {previewResult.errorCode || ''} ·{' '}
                        {previewResult.responseTimeMs ?? '—'} ms
                      </span>
                    </div>
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-panel p-3 text-xs text-ink">
                      {(() => {
                        try {
                          return JSON.stringify(JSON.parse(previewResult.responseBody), null, 2);
                        } catch {
                          return previewResult.responseBody || previewResult.errorCode || '(Không có body)';
                        }
                      })()}
                    </pre>
                  </div>
                )}
                <p className="text-xs text-muted">
                  State hiện tại: <span className="font-mono text-ink">{server.scenarioState}</span>. Một
                  Endpoint có thể tự chuyển State sau khi chạy.
                </p>
              </section>
            )}
            {tab === 'logs' && (
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-ink">Request Logs (tối đa 200)</h3>
                  <div className="flex gap-2">
                    <button
                      className={button}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          setLogs(await api.logs(selectedId));
                        })
                      }
                    >
                      <RefreshCw size={15} /> Tải lại
                    </button>
                    <button
                      className={button}
                      type="button"
                      disabled={busy || !logs.length}
                      onClick={() => setDeleteDialog({ kind: 'logs' })}
                    >
                      <Trash2 size={15} /> Xóa logs
                    </button>
                  </div>
                </div>
                <p className="text-xs text-muted">
                  Logs chỉ lưu phương thức, mẫu đường dẫn, status, độ trễ và mã lỗi. Không lưu query, header,
                  token, request hoặc response body.
                </p>
                {logs.length === 0 ? (
                  <p className="text-sm text-muted">Chưa có request nào.</p>
                ) : (
                  <div className="max-h-[540px] space-y-2 overflow-y-auto">
                    {logs.map((l) => (
                      <div
                        key={l.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm"
                      >
                        <div>
                          <div className="font-mono text-ink">
                            {l.method} {l.routeLabel}
                          </div>
                          <div className="text-xs text-muted">{stamp(l.createdAt)}</div>
                        </div>
                        <div className={`text-right ${tag(l.httpStatus)}`}>
                          {l.errorCode || `HTTP ${l.httpStatus}`}
                          <div className="text-xs text-muted">{l.responseTimeMs ?? '—'} ms</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
            {tab === 'ai' && (
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-brand" />
                  <h3 className="font-semibold text-ink">AI Mock Generator</h3>
                </div>
                <p className="text-sm text-muted">
                  Mô tả nghiệp vụ, Gemini đề xuất các Endpoint và response mẫu. Chỉ lưu sau khi người dùng
                  duyệt. Không nhập token hoặc dữ liệu bí mật.
                </p>
                <label className="block text-xs text-muted">
                  Mô tả nghiệp vụ
                  <textarea
                    className={`${control} mt-1`}
                    rows={4}
                    maxLength={1200}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Tạo API đơn hàng: GET /orders/:id trả 200, GET /orders/999 trả 404, POST /orders trả 201"
                  />
                </label>
                <button
                  className={primary}
                  disabled={busy || description.trim().length < 12}
                  onClick={() => void generate()}
                  type="button"
                >
                  <Sparkles size={15} /> Tạo đề xuất bằng AI
                </button>
                {aiModel && (
                  <p className="text-xs text-muted">
                    Mô hình: {aiModel}. Kết quả là đề xuất, không được tự động áp dụng.
                  </p>
                )}
                {proposals.map((p, i) => (
                  <label
                    key={i}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3"
                  >
                    <input
                      type="checkbox"
                      checked={selectedProposals.includes(i)}
                      onChange={(e) =>
                        setSelectedProposals((old) =>
                          e.target.checked ? [...old, i] : old.filter((n) => n !== i),
                        )
                      }
                      className="mt-1"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink">
                        {p.method} {p.pathPattern} · HTTP {p.statusCode}
                      </span>
                      <span className="block text-sm text-ink">{p.name}</span>
                      <span className="block text-xs text-muted">{p.explanation}</span>
                      <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface p-2 text-xs text-muted">
                        {JSON.stringify(p.responseBody, null, 2)}
                      </pre>
                    </span>
                  </label>
                ))}
                {proposals.length > 0 && (
                  <button
                    type="button"
                    className={primary}
                    disabled={busy || selectedProposals.length === 0}
                    onClick={() => void saveProposals()}
                  >
                    <Save size={15} /> Lưu {selectedProposals.length} Endpoint đã chọn
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </div>
      <ActionDialog
        open={Boolean(deleteDialog)}
        title={
          deleteDialog?.kind === 'server'
            ? 'Xóa Mock Server?'
            : deleteDialog?.kind === 'endpoint'
              ? 'Xóa Mock Endpoint?'
              : 'Xóa toàn bộ request logs?'
        }
        description={
          deleteDialog?.kind === 'server'
            ? 'Toàn bộ Endpoint và logs của Mock Server này sẽ bị xóa. Các API Request đã lưu trỏ vào Mock Server sẽ không hoạt động nữa.'
            : deleteDialog?.kind === 'endpoint'
              ? 'Endpoint đã xóa sẽ không còn trả response.'
              : 'Không thể khôi phục request logs sau khi xóa.'
        }
        danger
        name={deleteDialog?.kind === 'server' ? server?.name : undefined}
        confirmLabel="Xác nhận xóa"
        busy={busy}
        onClose={() => setDeleteDialog(null)}
        onConfirm={() => {
          if (deleteDialog?.kind === 'server') void removeServer();
          else if (deleteDialog?.kind === 'endpoint') void removeEndpoint();
          else
            void run(async () => {
              await api.clearLogs(selectedId);
              setLogs([]);
              setDeleteDialog(null);
              notify('Đã xóa request logs.');
            });
        }}
      />
    </>
  );
}
