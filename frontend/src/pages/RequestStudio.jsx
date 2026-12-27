import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ArrowLeft,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  Plus,
  Trash2,
  Link2,
  Code2,
  History,
  Settings2,
  CheckCircle2,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createRequestApi, requestLibraryPath } from '../services/requestApi';
import AssertionPanel from '../components/requests/AssertionPanel';
import ExecutionHistoryPanel from '../components/requests/ExecutionHistoryPanel';
import ActionDialog from '../components/ui/ActionDialog';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const input =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-brand disabled:opacity-50';
const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-panel-hover disabled:opacity-50';
const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50';

function validUrl(value) {
  try {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

function initialForm(request) {
  return { name: request.name, method: request.method, url: request.url, clearQuery: false };
}

function asMessage(error) {
  return error?.message || 'Không thực hiện được yêu cầu. Hãy thử lại.';
}

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function RequestStudio() {
  const { workspaceId, projectId, requestId } = useParams();
  const { apiFetch } = useAuth();
  const api = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const back = requestLibraryPath(workspaceId, projectId);
  const [record, setRecord] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(null);
  const [confirmRevert, setConfirmRevert] = useState(false);
  const busy = busyAction !== null;
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState('params');
  // Persisted secrets are NEVER fetched. These controls explicitly replace or clear them.
  const [headersAction, setHeadersAction] = useState('keep');
  const [headersText, setHeadersText] = useState('{}');
  const [headerRows, setHeaderRows] = useState([]);
  const nextHeaderId = useRef(0);
  function syncHeaders(rows) {
    setHeaderRows(rows);
    setHeadersText(
      JSON.stringify(
        Object.fromEntries(rows.filter((row) => row.key.trim()).map((row) => [row.key, row.value])),
      ),
    );
  }
  function addHeader() {
    syncHeaders([...headerRows, { id: ++nextHeaderId.current, key: '', value: '' }]);
  }
  function updateHeader(id, field, value) {
    syncHeaders(headerRows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }
  function removeHeader(id) {
    syncHeaders(headerRows.filter((row) => row.id !== id));
  }
  const [bodyAction, setBodyAction] = useState('keep');
  const [bodyText, setBodyText] = useState('');
  const [revision, setRevision] = useState(0);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [paramRows, setParamRows] = useState([]);
  const [responseTab, setResponseTab] = useState('overview');
  const nextParamId = useRef(0);
  const rowsFromUrl = useCallback((value) => {
    try {
      return [...new URL(value).searchParams.entries()].map(([key, val]) => ({
        id: ++nextParamId.current,
        key,
        value: val,
        enabled: true,
      }));
    } catch {
      return [];
    }
  }, []);
  // The authenticated owner receives the saved URL, including its query parameters.
  function onUrlChanged(value) {
    patchDraft({ url: value, clearQuery: false });
    setParamRows(rowsFromUrl(value));
  }
  function syncParamRows(rows) {
    setParamRows(rows);
    if (!form || !validUrl(form.url)) return;
    const url = new URL(form.url);
    url.search = '';
    for (const row of rows) if (row.enabled && row.key.trim()) url.searchParams.append(row.key, row.value);
    patchDraft({
      url: url.toString(),
      clearQuery: !rows.some((row) => row.enabled && row.key.trim()) && record?.hasQuery === true,
    });
  }
  function addParam() {
    setParamRows((old) => [...old, { id: ++nextParamId.current, key: '', value: '', enabled: true }]);
  }
  function changeParam(id, field, value) {
    syncParamRows(paramRows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }
  function removeParam(id) {
    syncParamRows(paramRows.filter((row) => row.id !== id));
  }

  useEffect(() => {
    let active = true;
    // Defer state synchronization: React effects should not trigger a synchronous render cascade.
    Promise.resolve().then(() => {
      if (!active) return;
      setLoading(true);
      setRecord(null);
      setForm(null);
      setResult(null);
      setError('');
      setHeadersAction('keep');
      setHeadersText('{}');
      setHeaderRows([]);
      setBodyAction('keep');
      setBodyText('');
    });
    api
      .get(workspaceId, projectId, requestId)
      .then((data) => {
        if (active) {
          setRecord(data);
          setForm(initialForm(data));
          setParamRows(rowsFromUrl(data.url));
        }
      })
      .catch((err) => {
        if (active) setError(asMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, workspaceId, projectId, requestId, revision, rowsFromUrl]);

  const draftChanged = !!(
    record &&
    form &&
    (form.name !== record.name ||
      form.method !== record.method ||
      form.url !== record.url ||
      form.clearQuery ||
      headersAction !== 'keep' ||
      bodyAction !== 'keep')
  );
  const valid = !!(
    form &&
    form.name.trim().length >= 2 &&
    form.name.trim().length <= 150 &&
    form.url.trim().length <= 2048 &&
    validUrl(form.url.trim())
  );

  const patchDraft = useCallback(
    (partial) => setForm((current) => (current ? { ...current, ...partial } : current)),
    [],
  );

  async function run(action, actionType) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction(actionType);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(asMessage(err));
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!record || !valid || !draftChanged) return;
    let parsedHeaders;
    if (headersAction === 'replace') {
      const activeHeaders = headerRows.filter((row) => row.key.trim());
      if (new Set(activeHeaders.map((row) => row.key.toLowerCase())).size !== activeHeaders.length) {
        setError('Tên Header bị trùng. Mỗi Header chỉ nên xuất hiện một lần.');
        return;
      }
      try {
        parsedHeaders = JSON.parse(headersText);
        if (
          !parsedHeaders ||
          Array.isArray(parsedHeaders) ||
          typeof parsedHeaders !== 'object' ||
          Object.keys(parsedHeaders).length > 100 ||
          Object.entries(parsedHeaders).some(
            ([key, value]) => !key || key.length > 256 || typeof value !== 'string' || value.length > 8192,
          )
        ) {
          setError('Headers phải là JSON object với tối đa 100 cặp tên/giá trị dạng chuỗi.');
          return;
        }
      } catch {
        setError('Headers phải là JSON hợp lệ, ví dụ {"Accept":"application/json"}.');
        return;
      }
    }
    if (bodyAction === 'replace' && bodyText.length > 100000) {
      setError('Body tối đa 100.000 ký tự.');
      return;
    }
    const payload = {
      name: form.name.trim(),
      method: form.method,
      url: form.url.trim(),
      ...(form.clearQuery ? { clearQuery: true } : {}),
      ...(headersAction === 'replace' ? { headers: parsedHeaders } : {}),
      ...(headersAction === 'clear' ? { headers: {} } : {}),
      ...(bodyAction === 'replace' ? { body: bodyText } : {}),
      ...(bodyAction === 'clear' ? { body: null } : {}),
    };
    await run(async () => {
      const updated = await api.update(workspaceId, projectId, requestId, payload);
      setRecord(updated);
      setForm(initialForm(updated));
      setParamRows(rowsFromUrl(updated.url));
      setHeadersAction('keep');
      setHeadersText('{}');
      setHeaderRows([]);
      setBodyAction('keep');
      setBodyText('');
      setResult(null);
    }, 'save');
  }

  async function execute() {
    if (!record || draftChanged) {
      setError('Bạn đang có thay đổi chưa lưu. Hãy Save hoặc khôi phục bản đã lưu trước khi Send.');
      return;
    }
    await run(async () => {
      setResult(null);
      const data = await api.execute(workspaceId, projectId, requestId);
      setResult(data);
      setHistoryRefresh((n) => n + 1);
    }, 'send');
  }

  const saved = !draftChanged;
  const tabs = [
    { id: 'params', label: 'Params', icon: Link2 },
    { id: 'headers', label: 'Headers', icon: Settings2 },
    { id: 'body', label: 'Body', icon: Code2 },
    { id: 'assertions', label: 'Assertions', icon: CheckCircle2 },
  ];
  return (
    <>
      <PageHeader title="Request Studio" description="Cấu hình và kiểm thử API" />
      <div className="space-y-5 pb-7">
        <Link
          to={back}
          className="inline-flex items-center gap-2 text-sm text-muted transition hover:text-brand"
        >
          <ArrowLeft size={16} /> Quay lại API Library
        </Link>
        {error && (
          <p role="alert" className="rounded-xl border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        {loading && (
          <div role="status" className="rounded-2xl border border-line bg-panel p-8 text-sm text-muted">
            Đang tải Request Studio...
          </div>
        )}
        {!loading && !record && (
          <div className="rounded-2xl border border-line bg-panel p-6 text-sm text-muted">
            Không tìm thấy request hoặc không có quyền truy cập.{' '}
            <button className="text-brand underline" onClick={() => setRevision((v) => v + 1)} type="button">
              Thử lại
            </button>
          </div>
        )}
        {record && form && (
          <>
            <section
              className="rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5"
              aria-label="Request Editor"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-xl bg-brand/15 p-2.5 text-brand">
                    <Code2 size={21} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold text-ink">Request Editor</h2>
                    <p className="text-xs text-muted">Sửa cấu hình, lưu trước khi chạy</p>
                  </div>
                </div>
                <div
                  role="status"
                  aria-live="polite"
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${saved ? 'border-line bg-surface' : 'border-warning/40 bg-warning/10'}`}
                >
                  <span className={saved ? 'text-up' : 'text-warning'}>
                    {saved ? '● Đã lưu' : '● Chưa lưu'}
                  </span>
                </div>
              </div>
              <form onSubmit={save} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(180px,0.9fr)_minmax(0,2fr)]">
                  <label className="block space-y-1 text-xs text-muted">
                    Request Name
                    <input
                      className={input}
                      value={form.name}
                      onChange={(e) => patchDraft({ name: e.target.value })}
                      maxLength={150}
                      disabled={busy}
                      aria-label="Request Name"
                    />
                  </label>
                  <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-2 sm:grid-cols-[130px_minmax(0,1fr)]">
                    <label className="block space-y-1 text-xs text-muted">
                      Method
                      <select
                        className={input}
                        value={form.method}
                        disabled={busy}
                        onChange={(e) => patchDraft({ method: e.target.value })}
                      >
                        {METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block min-w-0 space-y-1 text-xs text-muted">
                      Request URL
                      <input
                        type="url"
                        className={`${input} font-mono`}
                        value={form.url}
                        disabled={busy}
                        maxLength={2048}
                        required
                        spellCheck={false}
                        onChange={(e) => onUrlChanged(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      className={secondaryButton}
                      onClick={() => {
                        if (draftChanged) {
                          setConfirmRevert(true);
                          return;
                        }
                        setRevision((x) => x + 1);
                      }}
                    >
                      <RefreshCw size={15} /> Hoàn tác
                    </button>
                    <button
                      type="submit"
                      disabled={busy || !valid || !draftChanged}
                      className={secondaryButton}
                    >
                      <Save size={16} /> {busyAction === 'save' ? 'Đang lưu...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || draftChanged}
                      onClick={execute}
                      className={`${primaryButton} shadow-lg shadow-brand/20`}
                    >
                      <Play size={16} /> {busyAction === 'send' ? 'Đang chạy...' : 'Send'}
                    </button>
                  </div>
                </div>
                {['GET', 'HEAD'].includes(form.method) && record.hasBody && bodyAction !== 'clear' && (
                  <p className="text-xs text-warning">
                    Request GET/HEAD có Body đã lưu. Nên xóa Body trước khi Send để tránh lỗi cấu hình.
                  </p>
                )}
              </form>
            </section>

            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
              <section
                className="min-w-0 rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5"
                aria-label="Request Configuration"
              >
                <div className="mb-3 flex items-center gap-2">
                  <Settings2 size={19} className="text-brand" />
                  <h2 className="text-lg font-semibold text-ink">Request Configuration</h2>
                </div>
                <div
                  role="tablist"
                  aria-label="Request configuration"
                  className="mb-5 flex gap-1 overflow-x-auto border-b border-line pb-2"
                >
                  {tabs.map(({ id, label, icon: Icon }) => (
                    <button
                      role="tab"
                      aria-selected={activeTab === id}
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm transition ${activeTab === id ? 'bg-brand/20 font-semibold text-brand' : 'text-muted hover:bg-panel-hover hover:text-ink'}`}
                    >
                      <Icon size={15} />
                      {label}
                    </button>
                  ))}
                  <button
                    role="tab"
                    aria-selected={false}
                    type="button"
                    onClick={() =>
                      document.getElementById('studio-history')?.scrollIntoView({ behavior: 'smooth' })
                    }
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted hover:bg-panel-hover hover:text-ink"
                  >
                    <History size={15} />
                    History
                  </button>
                </div>
                {activeTab === 'params' && (
                  <div className="space-y-4 text-sm">
                    <div>
                      <h3 className="font-semibold text-ink">Query Parameters</h3>
                      <p className="mt-1 text-xs text-muted">
                        Thêm, sửa hoặc xóa tham số tại đây. Các thay đổi sẽ được lưu khi bấm Save.
                      </p>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-line">
                      <table className="w-full min-w-[470px] text-left text-sm">
                        <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
                          <tr>
                            <th className="px-3 py-3">Bật</th>
                            <th className="px-3 py-3">Key</th>
                            <th className="px-3 py-3">Value</th>
                            <th className="px-3 py-3 text-right">Xóa</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paramRows.length ? (
                            paramRows.map((row) => (
                              <tr key={row.id} className="border-t border-line">
                                <td className="px-3 py-2">
                                  <input
                                    type="checkbox"
                                    aria-label={`Bật tham số ${row.key || 'mới'}`}
                                    checked={row.enabled}
                                    disabled={busy}
                                    onChange={(e) => changeParam(row.id, 'enabled', e.target.checked)}
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    className={input}
                                    placeholder="productId"
                                    value={row.key}
                                    disabled={busy}
                                    onChange={(e) => changeParam(row.id, 'key', e.target.value)}
                                  />
                                </td>
                                <td className="p-2">
                                  <input
                                    className={input}
                                    placeholder="123"
                                    value={row.value}
                                    disabled={busy}
                                    onChange={(e) => changeParam(row.id, 'value', e.target.value)}
                                  />
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    aria-label={`Xóa tham số ${row.key || 'mới'}`}
                                    onClick={() => removeParam(row.id)}
                                    className="rounded-lg p-2 text-down hover:bg-down/10"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={4} className="px-4 py-6 text-center text-xs text-muted">
                                Chưa có tham số nào trong URL.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <button type="button" disabled={busy} onClick={addParam} className={secondaryButton}>
                      <Plus size={16} /> Thêm tham số
                    </button>
                  </div>
                )}
                {activeTab === 'headers' && (
                  <div className="space-y-3 text-sm">
                    <h3 className="font-semibold text-ink">Request Headers</h3>
                    <p className="text-xs text-muted">
                      Headers đã lưu:{' '}
                      <strong className="text-ink">{record.hasHeaders ? 'Có (đã ẩn)' : 'Không có'}</strong>.
                      Không đọc lại được giá trị bí mật.
                    </p>
                    <label className="block space-y-1 text-xs text-muted">
                      Khi Save
                      <select
                        className={input}
                        value={headersAction}
                        disabled={busy}
                        onChange={(e) => setHeadersAction(e.target.value)}
                      >
                        <option value="keep">Giữ nguyên toàn bộ Headers đã lưu</option>
                        <option value="replace">Thay thế toàn bộ Headers</option>
                        <option value="clear">Xóa Headers đã lưu</option>
                      </select>
                    </label>
                    {headersAction === 'replace' && (
                      <div className="space-y-3">
                        <p className="text-xs text-warning">
                          Thao tác này thay thế toàn bộ Headers đã lưu, bao gồm Authorization nếu có. Chỉ nhập
                          Headers mới thực sự cần thiết.
                        </p>
                        <div className="overflow-x-auto rounded-xl border border-line">
                          <table className="w-full min-w-[420px] text-left text-sm">
                            <thead className="bg-surface text-xs text-muted">
                              <tr>
                                <th className="px-3 py-2">Header</th>
                                <th className="px-3 py-2">Value</th>
                                <th className="px-3 py-2">Xóa</th>
                              </tr>
                            </thead>
                            <tbody>
                              {headerRows.length ? (
                                headerRows.map((row) => (
                                  <tr key={row.id} className="border-t border-line">
                                    <td className="p-2">
                                      <input
                                        className={input}
                                        value={row.key}
                                        placeholder="Accept"
                                        disabled={busy}
                                        onChange={(e) => updateHeader(row.id, 'key', e.target.value)}
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        className={input}
                                        value={row.value}
                                        placeholder="application/json"
                                        disabled={busy}
                                        onChange={(e) => updateHeader(row.id, 'value', e.target.value)}
                                      />
                                    </td>
                                    <td className="p-2">
                                      <button
                                        type="button"
                                        aria-label="Xóa Header"
                                        disabled={busy}
                                        className="rounded-lg p-2 text-down hover:bg-down/10"
                                        onClick={() => removeHeader(row.id)}
                                      >
                                        <Trash2 size={16} />
                                      </button>
                                    </td>
                                  </tr>
                                ))
                              ) : (
                                <tr>
                                  <td colSpan={3} className="p-4 text-center text-xs text-muted">
                                    Chưa thêm Header mới.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <button type="button" className={secondaryButton} disabled={busy} onClick={addHeader}>
                          <Plus size={15} /> Thêm Header
                        </button>
                      </div>
                    )}
                    {headersAction === 'clear' && (
                      <p className="text-xs text-warning">
                        Toàn bộ Headers đã lưu sẽ được thay bằng object rỗng khi Save.
                      </p>
                    )}
                  </div>
                )}
                {activeTab === 'body' && (
                  <div className="space-y-3 text-sm">
                    <h3 className="font-semibold text-ink">Request Body</h3>
                    <p className="text-xs text-muted">
                      Body đã lưu:{' '}
                      <strong className="text-ink">{record.hasBody ? 'Có (đã ẩn)' : 'Không có'}</strong>.
                      Không thể đọc lại nội dung.
                    </p>
                    <label className="block space-y-1 text-xs text-muted">
                      Khi Save
                      <select
                        className={input}
                        disabled={busy}
                        value={bodyAction}
                        onChange={(e) => setBodyAction(e.target.value)}
                      >
                        <option value="keep">Giữ nguyên Body đã lưu</option>
                        <option value="replace">Thay thế toàn bộ Body</option>
                        <option value="clear">Xóa Body</option>
                      </select>
                    </label>
                    {bodyAction === 'replace' && (
                      <label className="block space-y-1 text-xs text-muted">
                        Body mới (raw, tối đa 100.000 ký tự)
                        <textarea
                          className={`${input} font-mono`}
                          rows={9}
                          maxLength={100000}
                          spellCheck={false}
                          disabled={busy}
                          value={bodyText}
                          onChange={(e) => setBodyText(e.target.value)}
                          placeholder={'{"name":"demo"}'}
                        />
                      </label>
                    )}
                    {bodyAction === 'clear' && (
                      <p className="text-xs text-warning">Body đã lưu sẽ bị xóa khi Save.</p>
                    )}
                    <p className="text-xs text-muted">
                      Nếu gửi JSON, hãy thêm Header Content-Type: application/json khi API yêu cầu.
                    </p>
                  </div>
                )}
                {activeTab === 'assertions' && (
                  <AssertionPanel
                    api={api}
                    workspaceId={workspaceId}
                    projectId={projectId}
                    requestId={requestId}
                    onChanged={() => setResult(null)}
                  />
                )}
              </section>

              <section
                className="min-w-0 rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5"
                aria-label="Execution Result"
              >
                <div className="mb-4 flex items-center gap-2">
                  <Play size={19} className="text-brand" />
                  <h2 className="text-lg font-semibold text-ink">Execution Result</h2>
                </div>
                {result && (
                  <div className="mb-5 grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface p-3 text-center text-xs sm:text-sm">
                    <div className="font-semibold text-brand">HTTP {result.statusCode ?? '—'}</div>
                    <div className="border-x border-line text-ink">{result.responseTimeMs ?? '—'} ms</div>
                    <div className={result.isSuccess ? 'font-semibold text-up' : 'font-semibold text-down'}>
                      {result.isSuccess ? 'PASS' : 'FAIL'}
                    </div>
                  </div>
                )}
                <div
                  className="mb-4 flex gap-1 border-b border-line pb-2"
                  role="tablist"
                  aria-label="Execution metadata tabs"
                >
                  {['overview', 'headers', 'assertions'].map((tab) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={responseTab === tab}
                      key={tab}
                      onClick={() => setResponseTab(tab)}
                      className={`rounded-lg px-3 py-2 text-xs capitalize ${responseTab === tab ? 'bg-brand/20 font-semibold text-brand' : 'text-muted hover:bg-panel-hover'}`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                {!result ? (
                  <div className="flex min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface p-6 text-center">
                    <ShieldAlert size={30} className="mb-3 text-brand" />
                    <p className="font-medium text-ink">Sẵn sàng kiểm thử API</p>
                    <p className="mt-2 max-w-xs text-xs leading-5 text-muted">
                      Bấm Send để thực thi cấu hình đã lưu. Response body sẽ được ẩn để bảo vệ dữ liệu.
                    </p>
                  </div>
                ) : responseTab === 'overview' ? (
                  <div className="space-y-3 text-sm">
                    <p className="flex items-center gap-2 rounded-xl border border-line bg-surface p-3 text-muted">
                      <ShieldAlert size={18} className="shrink-0 text-brand" /> Response body được ẩn theo
                      chính sách bảo mật.
                    </p>
                    <p className="text-muted">
                      Thời gian: <span className="text-ink">{formatTime(result.executedAt)}</span>
                    </p>
                    <p className="break-all text-xs text-muted">
                      Execution ID: <code className="text-ink">{result.executionId}</code>
                    </p>
                    {result.errorMessage && <p className="text-down">Lỗi: {result.errorMessage}</p>}
                  </div>
                ) : responseTab === 'headers' ? (
                  <div className="space-y-2">
                    <p className="text-xs text-muted">Response headers</p>
                    <pre className="overflow-x-auto rounded-lg bg-surface p-3 text-xs text-ink">
                      {JSON.stringify(result.responseHeaders ?? {}, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {!result.assertionResults?.length ? (
                      <p className="text-sm text-muted">Không có Assertion đang bật được đánh giá.</p>
                    ) : (
                      result.assertionResults.map((a, i) => (
                        <div key={a.id ?? i} className="rounded-xl border border-line bg-surface p-3 text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="text-ink">
                              {a.type} {a.operator} {a.target ?? ''}
                            </span>
                            <span className={a.passed ? 'text-up' : 'text-down'}>
                              {a.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </div>
                          <p className="mt-2 text-muted">
                            Actual: {String(a.actual ?? '—')} · Expected: {String(a.expected ?? '—')}
                            {a.reason ? ` · ${a.reason}` : ''}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </div>
            <section
              id="studio-history"
              aria-label="Recent Executions"
              className="rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5"
            >
              <div className="mb-3 flex items-center gap-2">
                <History size={19} className="text-brand" />
                <h2 className="text-lg font-semibold text-ink">Recent Executions</h2>
              </div>
              <ExecutionHistoryPanel
                api={api}
                workspaceId={workspaceId}
                projectId={projectId}
                requestId={requestId}
                refreshKey={historyRefresh}
                embedded
              />
            </section>
          </>
        )}
      </div>
      <ActionDialog
        open={confirmRevert}
        title="Hoàn tác thay đổi?"
        description="Các thay đổi chưa lưu sẽ bị mất. Bạn có muốn tải lại cấu hình đã lưu?"
        confirmLabel="Hoàn tác"
        onClose={() => setConfirmRevert(false)}
        onConfirm={() => {
          setConfirmRevert(false);
          setRevision((x) => x + 1);
        }}
      />
    </>
  );
}
