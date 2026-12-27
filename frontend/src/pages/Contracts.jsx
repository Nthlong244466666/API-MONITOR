/* API_MONITOR_V44_CONTRACTS_UX_NO_EXAMPLE */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  FilePlus2,
  GitCompareArrows,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import ActionDialog from '../components/ui/ActionDialog';
import { useAuth } from '../contexts/AuthContext';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import { createRequestApi } from '../services/requestApi';
import { createContractsApi } from '../services/contractsApi';
const input =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand';
const btn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink hover:bg-panel-hover disabled:opacity-40';
const primary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-40';
const stamp = (v) => (v ? new Date(v).toLocaleString('vi-VN') : '—');
export default function Contracts() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createContractsApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const requestsApi = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const [workspaces, setWorkspaces] = useState([]),
    [workspaceId, setWorkspaceId] = useState(''),
    [projects, setProjects] = useState([]),
    [projectId, setProjectId] = useState('');
  const [contracts, setContracts] = useState([]),
    [current, setCurrent] = useState(null),
    [requests, setRequests] = useState([]),
    [checks, setChecks] = useState([]);
  const [name, setName] = useState(''),
    [version, setVersion] = useState('1.0.0'),
    [source, setSource] = useState(''),
    [format, setFormat] = useState('auto');
  const [selectedRequest, setSelectedRequest] = useState(''),
    [diffId, setDiffId] = useState(''),
    [comparison, setComparison] = useState(null);
  const [sample, setSample] = useState('{"id":"123","status":"PAID"}'),
    [samplePath, setSamplePath] = useState('/orders/123'),
    [sampleStatus, setSampleStatus] = useState('200'),
    [sampleMethod, setSampleMethod] = useState('GET'),
    [sampleContentType, setSampleContentType] = useState('application/json'),
    [sampleResult, setSampleResult] = useState(null);
  const [aiPrompt, setAiPrompt] = useState(''),
    [aiResult, setAiResult] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [deleteOpen, setDeleteOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    workspaceApi
      .list()
      .then((list) => {
        if (live) {
          setWorkspaces(list);
          setWorkspaceId((x) => x || list[0]?.id || '');
        }
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [workspaceApi]);
  useEffect(() => {
    let live = true;
    setProjects([]);
    setProjectId('');
    setContracts([]);
    setCurrent(null);
    if (workspaceId)
      projectApi
        .list(workspaceId)
        .then((list) => {
          if (live) {
            setProjects(list);
            setProjectId(list[0]?.id || '');
          }
        })
        .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [projectApi, workspaceId]);
  useEffect(() => {
    setCurrent(null);
    setName('');
    setVersion('1.0.0');
    setSource('');
    setFormat('auto');
    setChecks([]);
    setComparison(null);
    setAiResult(null);
    setSampleResult(null);
  }, [projectId]);
  useEffect(() => {
    let live = true;
    if (!projectId)
      return () => {
        live = false;
      };
    Promise.all([api.list(projectId), requestsApi.list(workspaceId, projectId)])
      .then(([items, reqs]) => {
        if (live) {
          setContracts(items);
          setRequests(reqs);
        }
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [api, requestsApi, projectId, workspaceId, revision]);
  async function act(fn, { refreshList = false } = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      if (refreshList) refresh();
      return r;
    } catch (e) {
      setError(e?.message || 'Không thực hiện được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }
  async function pick(id) {
    setError('');
    setAiResult(null);
    setComparison(null);
    setSampleResult(null);
    const item = await act(() => api.get(id));
    if (!item) return;
    setCurrent(item);
    setName(item.name);
    setVersion(item.version);
    setSource(JSON.stringify(item.definition, null, 2));
    setFormat('json');
    const list = await act(() => api.checks(id));
    if (list) setChecks(list);
  }
  async function save() {
    const body = { name: name.trim(), version: version.trim(), source, format };
    if (current) {
      const r = await act(() => api.update(current.id, body), { refreshList: true });
      if (r) {
        setCurrent(r);
        setSource(JSON.stringify(r.definition, null, 2));
        setFormat('json');
        setSampleResult(null);
      }
    } else {
      const r = await act(() => api.create({ ...body, projectId }), { refreshList: true });
      if (r) {
        void pick(r.id);
      }
    }
  }
  async function importFile(event) {
    const f = event.target.files?.[0];
    if (!f) return;
    if (f.size > 512000) {
      setError('File OpenAPI tối đa 500 KB.');
      return;
    }
    const text = await f.text();
    setSource(text);
    setFormat(/\.ya?ml$/i.test(f.name) ? 'yaml' : 'auto');
    setError('');
    event.target.value = '';
  }
  const linked = new Set(current?.bindings?.map((x) => x.requestId) || []);
  const definitionDirty = Boolean(current && source !== JSON.stringify(current.definition, null, 2));
  async function linkSelected() {
    if (!current || !selectedRequest) return;
    const id = current.id,
      added = await act(() => api.bind(id, selectedRequest), { refreshList: true });
    if (added) {
      setSelectedRequest('');
      await pick(id);
    }
  }
  async function unlinkRequest(requestId) {
    if (!current) return;
    const id = current.id,
      removed = await act(() => api.unbind(id, requestId), { refreshList: true });
    if (removed) await pick(id);
  }
  return (
    <>
      <PageHeader
        title="Contracts"
        description="Quản lý OpenAPI, kiểm tra cấu trúc response và theo dõi thay đổi hợp đồng API"
      />
      <div className="space-y-4">
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-muted">
            Workspace
            <select
              className={`${input} mt-1`}
              value={workspaceId}
              onChange={(e) => setWorkspaceId(e.target.value)}
            >
              {workspaces.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-muted">
            Project
            <select
              className={`${input} mt-1`}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {!projects.length && <option value="">Chưa có Project</option>}
              {projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-4 xl:grid-cols-[minmax(230px,1fr)_minmax(0,2.4fr)]">
          <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-ink">Contract Library ({contracts.length})</h2>
              <button
                className={btn}
                disabled={!projectId || busy}
                onClick={() => {
                  setCurrent(null);
                  setSource('');
                  setName('');
                  setVersion('1.0.0');
                  setFormat('auto');
                  setChecks([]);
                  setComparison(null);
                  setAiResult(null);
                  setSampleResult(null);
                }}
              >
                <Plus size={16} /> Tạo
              </button>
            </div>
            {!contracts.length && (
              <p className="text-sm text-muted">Chưa có Contract. Nhập OpenAPI hoặc tạo từ AI.</p>
            )}
            {contracts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void pick(c.id)}
                className={`w-full rounded-lg border p-3 text-left text-sm ${current?.id === c.id ? 'border-brand bg-brand/10' : 'border-line hover:bg-panel-hover'}`}
              >
                <span className="block font-semibold text-ink">{c.name}</span>
                <span className="mt-1 block text-xs text-muted">
                  v{c.version} · {c._count?.bindings ?? 0} Request · {c._count?.checks ?? 0} lượt kiểm tra
                </span>
              </button>
            ))}
          </section>
          <div className="space-y-4">
            <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-ink">{current ? 'Chỉnh sửa Contract' : 'Tạo Contract'}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <label className={btn}>
                    <FilePlus2 size={16} /> Import JSON / YAML
                    <input
                      aria-label="Chọn file OpenAPI"
                      type="file"
                      accept=".json,.yaml,.yml"
                      className="hidden"
                      onChange={(e) => void importFile(e)}
                    />
                  </label>
                  {current && (
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-2 rounded-lg border border-down/30 bg-down/5 px-3 py-2 text-sm font-medium text-down transition hover:bg-down/10 disabled:opacity-40"
                      disabled={busy}
                      onClick={() => setDeleteOpen(true)}
                      aria-label={`Xóa Contract ${current.name}`}
                    >
                      <Trash2 size={15} /> Xóa
                    </button>
                  )}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-muted">
                  Tên Contract
                  <input
                    className={`${input} mt-1`}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="text-sm text-muted">
                  Phiên bản
                  <input
                    className={`${input} mt-1`}
                    maxLength={40}
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                  />
                </label>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-ink">OpenAPI Definition</p>
                <p className="text-xs text-muted">
                  Định nghĩa Method, Path, HTTP Status và cấu trúc Response mà API cần đáp ứng. Đây không phải
                  nơi nhập JSON để kiểm tra.
                </p>
                <textarea
                  aria-label="OpenAPI Definition"
                  rows={13}
                  spellCheck={false}
                  className={`${input} resize-y font-mono text-xs`}
                  placeholder="Nhập định nghĩa OpenAPI dạng JSON hoặc YAML, hoặc chọn Import."
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value);
                    setSampleResult(null);
                  }}
                />
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <select
                  aria-label="Định dạng OpenAPI"
                  className={`${input} w-auto`}
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                >
                  <option value="auto">Tự nhận diện</option>
                  <option value="json">JSON</option>
                  <option value="yaml">YAML</option>
                </select>
                <button
                  className={primary}
                  disabled={busy || !projectId || name.trim().length < 2 || !source.trim()}
                  onClick={() => void save()}
                >
                  Lưu Contract
                </button>
              </div>
              {!current && (
                <p className="text-xs text-muted">
                  Lưu Contract để mở Schema Validation và liên kết API Requests.
                </p>
              )}
            </section>
            {current && (
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <h2 className="font-semibold text-ink">Schema Validation — Kiểm tra Response</h2>
                <p className="text-xs text-muted">
                  Nhập Response Body cùng Method, Path và HTTP Status để đối chiếu với OpenAPI Definition ở
                  trên. Việc kiểm tra mẫu không gửi API thật và không ghi lịch sử.
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <label className="text-xs text-muted">
                    Method
                    <select
                      className={`${input} mt-1`}
                      value={sampleMethod}
                      onChange={(e) => {
                        setSampleMethod(e.target.value);
                        setSampleResult(null);
                      }}
                    >
                      {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-muted">
                    HTTP Status
                    <input
                      className={`${input} mt-1`}
                      inputMode="numeric"
                      value={sampleStatus}
                      onChange={(e) => {
                        setSampleStatus(e.target.value);
                        setSampleResult(null);
                      }}
                    />
                  </label>
                  <label className="col-span-2 text-xs text-muted sm:col-span-1">
                    Path
                    <input
                      className={`${input} mt-1`}
                      value={samplePath}
                      onChange={(e) => {
                        setSamplePath(e.target.value);
                        setSampleResult(null);
                      }}
                    />
                  </label>
                </div>
                <label className="block text-xs text-muted">
                  Content-Type
                  <input
                    className={`${input} mt-1`}
                    value={sampleContentType}
                    onChange={(e) => {
                      setSampleContentType(e.target.value);
                      setSampleResult(null);
                    }}
                    placeholder="application/json"
                  />
                </label>
                <label className="block text-xs text-muted">
                  Response Body (JSON mẫu)
                  <textarea
                    aria-label="Response Body mẫu"
                    className={`${input} mt-1 font-mono text-xs`}
                    rows={6}
                    value={sample}
                    onChange={(e) => {
                      setSample(e.target.value);
                      setSampleResult(null);
                    }}
                    placeholder='{"id":"123","status":"PAID"}'
                  />
                </label>
                {definitionDirty && (
                  <p className="text-xs text-muted">Hãy lưu các thay đổi OpenAPI trước khi kiểm tra mẫu.</p>
                )}
                <button
                  className={btn}
                  disabled={busy || definitionDirty}
                  onClick={() =>
                    void act(async () => {
                      const result = await api.validateSample(current.id, {
                        method: sampleMethod,
                        url: 'https://example.com' + samplePath,
                        statusCode: Number(sampleStatus),
                        headers: { 'content-type': sampleContentType.trim() },
                        body: sample,
                      });
                      setSampleResult(result);
                    })
                  }
                >
                  Kiểm tra Schema
                </button>
                {sampleResult && (
                  <div className="space-y-2 rounded-lg border border-line bg-surface p-3 text-sm">
                    <p className={sampleResult.passed ? 'text-up' : 'text-down'}>
                      {sampleResult.passed ? 'PASS — Đúng Contract' : 'FAIL — Sai Contract'}
                    </p>
                    {sampleResult.issues?.map((e, i) => (
                      <p key={i} className="break-words text-muted">
                        {e.path} · {e.code} · {e.detail}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            )}
            <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-brand" />
                <h2 className="font-semibold text-ink">AI Schema Generator</h2>
              </div>
              <textarea
                className={input}
                rows={3}
                maxLength={700}
                placeholder="Ví dụ: API lấy đơn hàng theo ID, có id và status, HTTP 200 và 404"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
              />
              <button
                className={btn}
                disabled={busy || !projectId || aiPrompt.trim().length < 10}
                onClick={() =>
                  void act(async () => {
                    const r = await api.aiGenerate(projectId, aiPrompt);
                    setSource(r.source);
                    setFormat('json');
                    setCurrent(null);
                    setAiResult(null);
                  })
                }
              >
                <Sparkles size={15} /> Tạo Schema bằng AI
              </button>
            </section>
            {current && (
              <>
                <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                  <h2 className="font-semibold text-ink">Liên kết API Requests</h2>
                  <p className="text-xs text-muted">
                    Request được liên kết sẽ tự kiểm tra Contract khi gửi qua Request Studio, Testing Center
                    hoặc Mock Server.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <select
                      className={`${input} min-w-0 flex-1`}
                      value={selectedRequest}
                      onChange={(e) => setSelectedRequest(e.target.value)}
                    >
                      <option value="">Chọn Request trong Project</option>
                      {requests
                        .filter((x) => !linked.has(x.id))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.method} · {x.name}
                          </option>
                        ))}
                    </select>
                    <button
                      className={btn}
                      disabled={busy || !selectedRequest}
                      onClick={() => void linkSelected()}
                    >
                      Liên kết
                    </button>
                  </div>
                  {current.bindings?.map((x) => (
                    <div
                      key={x.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line p-2 text-sm"
                    >
                      <span className="truncate">
                        {requests.find((r) => r.id === x.requestId)?.name || 'Request đã chọn'}
                      </span>
                      <button className={btn} disabled={busy} onClick={() => void unlinkRequest(x.requestId)}>
                        Gỡ
                      </button>
                    </div>
                  ))}
                </section>
                <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                  <h2 className="font-semibold text-ink">Contract Diff & Breaking Changes</h2>
                  <div className="flex gap-2">
                    <select
                      className={`${input} flex-1`}
                      value={diffId}
                      onChange={(e) => setDiffId(e.target.value)}
                    >
                      <option value="">Chọn phiên bản để so sánh</option>
                      {contracts
                        .filter((x) => x.id !== current.id)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name} · v{x.version}
                          </option>
                        ))}
                    </select>
                    <button
                      className={btn}
                      disabled={busy || !diffId}
                      onClick={() =>
                        void act(async () => setComparison(await api.compare(diffId, current.id)))
                      }
                    >
                      <GitCompareArrows size={16} /> So sánh
                    </button>
                  </div>
                  {comparison && (
                    <div className="space-y-2">
                      <p className="text-sm text-muted">
                        Breaking Changes:{' '}
                        <span className="font-semibold text-down">{comparison.breaking}</span>
                      </p>
                      {comparison.changes.map((x, i) => (
                        <div key={i} className="rounded-lg border border-line p-2 text-xs">
                          <span className={x.severity === 'BREAKING' ? 'text-down' : 'text-muted'}>
                            {x.severity}
                          </span>{' '}
                          · {x.type} · {x.at}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                  <div className="flex justify-between gap-2">
                    <h2 className="font-semibold text-ink">AI Contract Review</h2>
                    <button
                      className={btn}
                      disabled={busy}
                      onClick={() => void act(async () => setAiResult(await api.aiReview(current.id)))}
                    >
                      <Sparkles size={16} /> Phân tích
                    </button>
                  </div>
                  {aiResult && <p className="whitespace-pre-wrap text-sm text-ink">{aiResult.summary}</p>}
                  <h3 className="text-sm font-semibold text-ink">Lịch sử kiểm tra</h3>
                  {!checks.length && (
                    <p className="text-sm text-muted">
                      Chưa có lượt kiểm tra. Liên kết Request rồi thực thi.
                    </p>
                  )}
                  {checks.map((x) => (
                    <div key={x.id} className="space-y-1 rounded-lg border border-line p-2 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted">
                          {stamp(x.createdAt)} · HTTP {x.httpStatus ?? '—'}
                        </span>
                        <span className={x.passed ? 'text-up' : 'text-down'}>
                          {x.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      {x.issues?.map((e, i) => (
                        <p key={i} className="text-muted">
                          {e.path} · {e.code}
                        </p>
                      ))}
                    </div>
                  ))}
                </section>
              </>
            )}
          </div>
        </div>
      </div>
      <ActionDialog
        open={deleteOpen}
        title="Xóa Contract?"
        danger
        confirmLabel="Xóa Contract"
        description="Hợp đồng, liên kết Request và lịch sử kiểm tra sẽ bị xóa. Không thể hoàn tác."
        busy={busy}
        onClose={() => setDeleteOpen(false)}
        onConfirm={async () => {
          const id = current?.id;
          if (!id) return;
          const r = await act(() => api.remove(id), { refreshList: true });
          if (r) {
            setCurrent(null);
            setDeleteOpen(false);
          }
        }}
      />
    </>
  );
}
