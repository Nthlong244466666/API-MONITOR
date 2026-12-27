// API Monitor v4.3 — context-aware, opt-in AI assistant. AI only proposes; user approves writes.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Sparkles, X, Plus, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { createRequestApi, requestStudioPath } from '../../services/requestApi';
import { createWorkspaceProjectApi } from '../../services/workspaceProjectApi';
import { createEnvironmentApi } from '../../services/environmentApi';
import { createMonitorApi } from '../../services/monitorApi';
const control =
  'w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand';
const button =
  'rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-panel-hover disabled:opacity-40';
const primary = 'rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';
const labels = {
  requests: 'AI Request Builder',
  assertions: 'AI Assertions',
  testing: 'AI Workflow Builder',
  environments: 'AI Environment Assistant',
  monitors: 'AI Monitor Advisor',
  incidents: 'AI Incident Insights',
  reports: 'AI Report Recommendations',
};
const descriptions = {
  requests: 'Tạo cấu hình API Request từ mô tả và Base URL do bạn nhập.',
  assertions: 'Đề xuất Assertions theo Method và mục tiêu kiểm thử.',
  testing: 'Sắp xếp API hiện có thành Collection và cấu hình Workflow.',
  environments: 'Gợi ý tên biến cần thiết. Giá trị biến được nhập và lưu riêng.',
  monitors: 'Gợi ý thông số giám sát cho một API Request.',
  incidents: 'Đối chiếu tình trạng Incident với các lượt kiểm thử liên quan.',
  reports: 'Đề xuất cải thiện dựa trên số liệu kiểm thử đã ghi nhận.',
};
const hints = {
  requests: 'Ví dụ: API quản lý đơn hàng gồm tạo đơn, lấy chi tiết, hủy đơn và liệt kê đơn hàng.',
  assertions: 'Ví dụ: kiểm tra HTTP 200, thời gian phản hồi dưới 1 giây và JSON có data.id.',
  testing: 'Ví dụ: chạy kiểm tra sức khỏe trước, kiểm tra dữ liệu sau; retry GET khi HTTP 5xx.',
  environments: 'Ví dụ: môi trường staging cần baseUrl, accessToken và tenantId.',
  monitors: 'Ví dụ: giám sát API quan trọng với cảnh báo nhanh nhưng hạn chế false alarm.',
  incidents: 'Ví dụ: tìm lý do gây gián đoạn và các bước xác nhận an toàn.',
  reports: 'Ví dụ: những rủi ro nổi bật và kiểm thử nào nên bổ sung trong tuần tới.',
};
const modeFromPath = (path) => {
  if (/^\/workspaces\/[^/]+\/projects\/[^/]+\/requests\/[^/]+\/?$/.test(path)) return 'assertions';
  if (path === '/requests' || /^\/workspaces\/[^/]+\/projects\/[^/]+\/requests\/?$/.test(path))
    return 'requests';
  if (path === '/testing') return 'testing';
  if (path === '/environments') return 'environments';
  if (path === '/monitors' || /^\/monitors\/[^/]+$/.test(path)) return 'monitors';
  if (path === '/incidents' || /^\/incidents\/[^/]+$/.test(path)) return 'incidents';
  if (path === '/reports') return 'reports';
  return null;
};
const textOf = (e) => e?.message || 'Thao tác chưa thực hiện được. Vui lòng thử lại.';
const notify = (mode) =>
  window.dispatchEvent(new CustomEvent('api-monitor:ai-updated', { detail: { mode } }));
const isRealUrl = (value) => {
  try {
    const u = new URL(value);
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      Boolean(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
};
export default function WorkspaceAiAssistant() {
  const { pathname } = useLocation();
  const mode = modeFromPath(pathname);
  const scopeKey = mode === 'assertions' || mode === 'incidents' ? pathname : mode;
  const { apiFetch } = useAuth();
  const requestApi = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const envApi = useMemo(() => createEnvironmentApi(apiFetch), [apiFetch]);
  const monitorApi = useMemo(() => createMonitorApi(apiFetch), [apiFetch]);
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState({});
  const current = drafts[scopeKey] ?? {};
  const setCurrent = useCallback(
    (partial) => setDrafts((old) => ({ ...old, [scopeKey]: { ...old[scopeKey], ...partial } })),
    [scopeKey],
  );
  const [workspaceId, setWorkspaceId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [workspaces, setWorkspaces] = useState([]);
  const [projects, setProjects] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [envs, setEnvs] = useState([]);
  const [environmentId, setEnvironmentId] = useState('');
  const [chosenIds, setChosenIds] = useState([]);
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [monitorName, setMonitorName] = useState('');
  const [enableMonitor, setEnableMonitor] = useState(false);
  const [variableValues, setVariableValues] = useState({});
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const routeParts = pathname.split('/').filter(Boolean);
  const studioWorkspace = mode === 'assertions' ? routeParts[1] : '';
  const studioProject = mode === 'assertions' ? routeParts[3] : '';
  const studioRequest = mode === 'assertions' ? routeParts[5] : '';
  const incidentId = mode === 'incidents' && routeParts.length === 2 ? routeParts[1] : '';
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open || !mode) return;
    let alive = true;
    setLoadingOptions(true);
    setOptionsError('');
    const fetchOptions = async () => {
      try {
        if (mode === 'requests') {
          const list = await workspaceApi.list();
          if (!alive) return;
          setWorkspaces(list || []);
          const fromPath = routeParts[0] === 'workspaces' ? routeParts[1] : '';
          setWorkspaceId((prev) => fromPath || prev || list?.[0]?.id || '');
        }
        if (mode === 'testing' || mode === 'monitors') {
          const result = await requestApi.catalog({ limit: 50 });
          if (!alive) return;
          setCatalog(result.items || []);
          setSelectedRequestId((old) => old || (result.items?.[0]?.id ?? ''));
        }
        if (mode === 'environments') {
          const result = await envApi.list();
          if (!alive) return;
          setEnvs(result.items || []);
          setEnvironmentId((old) => old || (result.items?.[0]?.id ?? ''));
        }
      } catch (e) {
        if (alive) setOptionsError(textOf(e));
      } finally {
        if (alive) setLoadingOptions(false);
      }
    };
    void fetchOptions();
    return () => {
      alive = false;
    };
  }, [open, mode, apiFetch, workspaceApi, requestApi, envApi]);
  useEffect(() => {
    if (!open || mode !== 'requests' || !workspaceId) {
      setProjects([]);
      return;
    }
    let alive = true;
    projectApi
      .list(workspaceId)
      .then((list) => {
        if (!alive) return;
        setProjects(list || []);
        setProjectId((old) => ((list || []).some((p) => p.id === old) ? old : list?.[0]?.id || ''));
      })
      .catch((e) => {
        if (alive) setOptionsError(textOf(e));
      });
    return () => {
      alive = false;
    };
  }, [open, mode, workspaceId, projectApi]);
  if (!mode) return null;
  const result = current.result;
  const prompt = current.prompt || '';
  const busy = current.busy === true;
  const applied = current.applied || {};
  const patchInput = (index, value) =>
    setCurrent({
      configs: { ...(current.configs || {}), [index]: value },
      applied: { ...applied, [index]: false },
      message: '',
    });
  const getConfig = (i) => {
    try {
      return JSON.parse(current.configs?.[i] || '');
    } catch {
      throw Error('Cấu hình JSON không hợp lệ. Vui lòng kiểm tra nội dung chỉnh sửa.');
    }
  };
  async function generate() {
    if (busy || prompt.trim().length < 12) return;
    const requestIds = mode === 'testing' ? chosenIds : undefined;
    if (mode === 'testing' && !requestIds.length) {
      setCurrent({ error: 'Chọn ít nhất một API Request trước khi tạo Workflow.' });
      return;
    }
    if (mode === 'assertions' && !studioRequest) {
      setCurrent({ error: 'Chỉ có thể tạo Assertions trong Request Studio.' });
      return;
    }
    if (mode === 'monitors' && !selectedRequestId) {
      setCurrent({ error: 'Chọn một API Request trước khi phân tích.' });
      return;
    }
    setCurrent({ busy: true, error: '', message: '', result: null, configs: {}, applied: {} });
    try {
      const data = await apiFetch('/ai-workspace/generate', {
        method: 'POST',
        body: {
          mode,
          prompt: prompt.trim(),
          ...(mode === 'testing' ? { requestIds } : {}),
          ...(mode === 'assertions' ? { requestId: studioRequest } : {}),
          ...(mode === 'monitors' ? { requestId: selectedRequestId } : {}),
          ...(incidentId ? { incidentId } : {}),
        },
      });
      const configs = {};
      data.items.forEach((x, i) => {
        configs[i] = JSON.stringify(x.config, null, 2);
      });
      setCurrent({
        result: data,
        configs,
        requestSnapshot: mode === 'testing' ? [...chosenIds] : [],
        error: '',
        message: '',
      });
    } catch (e) {
      setCurrent({ error: textOf(e) });
    } finally {
      setCurrent({ busy: false });
    }
  }
  async function applyItem(index) {
    if (busy || (mode !== 'requests' && applied[index])) return;
    setCurrent({ busy: true, error: '', message: '' });
    try {
      const config = getConfig(index);
      if (mode === 'requests') {
        if (!workspaceId || !projectId) throw Error('Chọn Workspace và Project đích.');
        if (!isRealUrl(baseUrl))
          throw Error('Nhập Base URL HTTP(S) hợp lệ, không chứa query, mật khẩu hoặc fragment.');
        if (
          !/^\/(?!\/)[^\r\n#]{0,240}$/.test(config.path || '') ||
          !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(config.method) ||
          typeof config.name !== 'string' ||
          config.name.trim().length < 2
        )
          throw Error('Method, tên hoặc đường dẫn API không hợp lệ.');
        const full = baseUrl.replace(/\/+$/, '') + config.path;
        if (full.length > 2048) throw Error('URL vượt giới hạn 2048 ký tự.');
        const headers = config.headers ?? {};
        if (typeof headers !== 'object' || Array.isArray(headers)) throw Error('Headers không hợp lệ.');
        const created = await requestApi.create(workspaceId, projectId, {
          name: config.name.trim().slice(0, 150),
          method: config.method,
          url: full,
          headers,
          body: config.body ?? null,
        });
        setCurrent({ lastLink: requestStudioPath(workspaceId, projectId, created.id) });
        notify('requests');
      } else if (mode === 'assertions') {
        if (!config.type || !config.operator) throw Error('Assertion không hợp lệ.');
        await requestApi.createAssertion(studioWorkspace, studioProject, studioRequest, config);
        notify('assertions');
      } else if (mode === 'testing') {
        const ids = current.requestSnapshot || [];
        if (!ids.length || !Array.isArray(config.steps) || !config.steps.length)
          throw Error('Danh sách bước không hợp lệ.');
        const selected = new Map(catalog.map((x) => [x.id, x]));
        const seen = new Set();
        const steps = config.steps.map((item) => {
          const id = ids[item.index],
            existing = selected.get(id);
          if (!existing || seen.has(id)) throw Error('AI đã đề xuất API không tồn tại hoặc bị trùng.');
          seen.add(id);
          const method = existing.method;
          const retryCount = ['GET', 'HEAD', 'OPTIONS'].includes(method)
            ? Math.min(3, Math.max(0, Number(item.retryCount) || 0))
            : 0;
          const condition = item.conditionVariable
            ? {
                variable: item.conditionVariable,
                operator: 'EXISTS',
                value: '',
                onFalse: item.onFalse === 'STOP' ? 'STOP' : 'SKIP',
              }
            : null;
          const extractRules =
            item.extractName && item.extractPath ? [{ name: item.extractName, path: item.extractPath }] : [];
          return {
            requestId: id,
            extractRules,
            urlTemplate: null,
            workflowPolicy: {
              condition,
              delayMs: Math.min(10000, Math.max(0, Number(item.delayMs) || 0)),
              retry: {
                maxRetries: retryCount,
                baseDelayMs: 400,
                retryOn: ['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429'],
                allowUnsafe: false,
              },
              onFailure: 'INHERIT',
            },
          };
        });
        if (typeof config.name !== 'string' || config.name.trim().length < 2)
          throw Error('Tên Collection không hợp lệ.');
        await apiFetch('/testing/collections', {
          method: 'POST',
          body: {
            name: config.name.trim().slice(0, 120),
            description: 'Tạo từ đề xuất AI — kiểm tra cấu hình trước khi chạy.',
            stopOnFailure: config.stopOnFailure === true,
            steps,
          },
        });
        notify('testing');
        setCurrent({ lastLink: '/testing' });
      } else if (mode === 'environments') {
        if (!environmentId) throw Error('Chọn Environment đích trước khi lưu biến.');
        if (!Array.isArray(config.variables) || !config.variables.length)
          throw Error('Danh sách biến không hợp lệ.');
        const existing = await envApi.variables(environmentId);
        const names = new Set(existing.map((x) => x.name));
        const prepared = config.variables.map((v) => ({
          name: v.name,
          isSecret: v.isSecret === true,
          value: variableValues[`${scopeKey}:${index}:${v.name}`] || '',
        }));
        if (
          prepared.some(
            (v) =>
              !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(v.name) || v.value.length < 1 || v.value.length > 4096,
          )
        )
          throw Error('Nhập giá trị hợp lệ cho toàn bộ biến được đề xuất.');
        if (prepared.some((v) => names.has(v.name)))
          throw Error('Có biến đã tồn tại trong Environment. Đổi tên trước khi lưu để tránh ghi đè.');
        for (const v of prepared) await envApi.saveVariable(environmentId, v);
        setVariableValues((old) => {
          const next = { ...old };
          for (const v of prepared) delete next[`${scopeKey}:${index}:${v.name}`];
          return next;
        });
        notify('environments');
      } else if (mode === 'monitors') {
        if (!selectedRequestId) throw Error('Chọn API Request cần giám sát.');
        const chosen = catalog.find((x) => x.id === selectedRequestId);
        if (!chosen) throw Error('Request đã chọn không còn trong thư viện.');
        const name = monitorName.trim() || `${chosen.name} Monitor`;
        await monitorApi.create({
          requestId: chosen.id,
          name: name.slice(0, 150),
          intervalSeconds: config.intervalSeconds,
          timeoutMs: config.timeoutMs,
          failureThreshold: config.failureThreshold,
          recoveryThreshold: config.recoveryThreshold,
          isEnabled: enableMonitor,
        });
        notify('monitors');
      } else return;
      setCurrent({ applied: { ...(current.applied || {}), [index]: true }, message: '' });
    } catch (e) {
      setCurrent({ error: textOf(e) });
    } finally {
      setCurrent({ busy: false });
    }
  }
  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Mở ${labels[mode]}`}
          className="fixed bottom-24 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-brand/40 bg-panel px-4 py-3 text-sm font-semibold text-brand shadow-lg hover:bg-panel-hover md:bottom-6 md:right-6"
        >
          <Sparkles size={18} /> AI Assistant
        </button>
      )}
      {open && (
        <aside
          role="dialog"
          aria-modal="false"
          aria-label={labels[mode]}
          className="fixed bottom-24 right-3 z-40 flex max-h-[min(82vh,800px)] w-[calc(100vw-1.5rem)] max-w-[485px] flex-col overflow-hidden rounded-xl border border-line bg-panel text-ink shadow-2xl md:bottom-6 md:right-6"
        >
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-semibold">
                <Sparkles size={17} className="text-brand" />
                {labels[mode]}
              </div>
              <p className="mt-1 text-xs text-muted">{descriptions[mode]}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng AI Assistant"
              className={button}
            >
              <X size={16} />
            </button>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {optionsError && (
              <p className="text-sm text-down" role="alert">
                {optionsError}
              </p>
            )}
            {loadingOptions && <p className="text-xs text-muted">Đang tải lựa chọn...</p>}
            {mode === 'requests' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted">
                  Workspace
                  <select
                    className={`${control} mt-1`}
                    value={workspaceId}
                    onChange={(e) => {
                      setWorkspaceId(e.target.value);
                      setProjectId('');
                    }}
                  >
                    {!workspaces.length && <option value="">Chưa có Workspace</option>}
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-muted">
                  Project
                  <select
                    className={`${control} mt-1`}
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                  >
                    {!projects.length && <option value="">Chưa có Project</option>}
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2 text-xs text-muted">
                  Base URL
                  <input
                    className={`${control} mt-1`}
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://api.example.com/v1"
                    autoComplete="off"
                  />
                </label>
              </div>
            )}
            {(mode === 'testing' || mode === 'monitors') && (
              <div className="space-y-2 rounded-lg border border-line p-3">
                <p className="text-xs font-semibold">
                  {mode === 'testing' ? 'Chọn API có sẵn (tối đa 30)' : 'Chọn API muốn giám sát'}
                </p>
                {catalog.length === 0 ? (
                  <p className="text-xs text-muted">
                    Chưa có API Request. Tạo Request trong Workspace trước.
                  </p>
                ) : (
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {catalog.map((r) => (
                      <label key={r.id} className="flex cursor-pointer items-center gap-2 py-1 text-xs">
                        <input
                          type={mode === 'testing' ? 'checkbox' : 'radio'}
                          name={mode === 'monitors' ? 'ai-monitor-request' : undefined}
                          checked={mode === 'testing' ? chosenIds.includes(r.id) : selectedRequestId === r.id}
                          onChange={(e) =>
                            mode === 'testing'
                              ? setChosenIds((old) =>
                                  e.target.checked
                                    ? old.length < 30
                                      ? [...old, r.id]
                                      : old
                                    : old.filter((id) => id !== r.id),
                                )
                              : setSelectedRequestId(r.id)
                          }
                        />
                        <span className="font-mono text-brand">{r.method}</span>
                        <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      </label>
                    ))}
                  </div>
                )}

                {mode === 'monitors' && (
                  <>
                    <label className="text-xs text-muted">
                      Tên Monitor
                      <input
                        className={`${control} mt-1`}
                        value={monitorName}
                        onChange={(e) => setMonitorName(e.target.value)}
                        placeholder="Monitor API chính"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={enableMonitor}
                        onChange={(e) => setEnableMonitor(e.target.checked)}
                      />{' '}
                      Bật giám sát ngay sau khi tạo
                    </label>
                  </>
                )}
              </div>
            )}
            {mode === 'environments' && (
              <label className="block text-xs text-muted">
                Environment đích
                <select
                  className={`${control} mt-1`}
                  value={environmentId}
                  onChange={(e) => setEnvironmentId(e.target.value)}
                >
                  {!envs.length && <option value="">Chưa có Environment</option>}
                  {envs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-xs text-muted">
              Mô tả yêu cầu
              <textarea
                className={`${control} mt-1 min-h-24 resize-y`}
                rows={3}
                maxLength={1200}
                value={prompt}
                onChange={(e) => setCurrent({ prompt: e.target.value, error: '' })}
                placeholder={hints[mode]}
              />
            </label>
            <label className="flex items-start gap-2 text-xs text-muted">
              <input
                className="mt-0.5"
                type="checkbox"
                checked={current.consent === true}
                onChange={(e) => setCurrent({ consent: e.target.checked })}
              />
              <span>
                Tôi xác nhận mô tả không chứa token, mật khẩu hoặc dữ liệu nhạy cảm và đồng ý gửi mô tả để AI
                xử lý.
              </span>
            </label>
            <button
              type="button"
              className={`${primary} w-full`}
              disabled={
                busy ||
                prompt.trim().length < 12 ||
                !current.consent ||
                (mode === 'testing' && !chosenIds.length)
              }
              onClick={() => void generate()}
            >
              {busy ? 'Đang xử lý...' : 'Tạo đề xuất bằng AI'}
            </button>
            {current.error && (
              <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
                {current.error}
              </p>
            )}
            {result && (
              <section className="space-y-3 border-t border-line pt-4">
                <h3 className="text-sm font-semibold">Kết quả đề xuất</h3>
                <p className="text-sm text-muted">{result.summary}</p>
                {result.items.map((item, i) => {
                  let parsed = null;
                  try {
                    parsed = JSON.parse(current.configs?.[i] || '');
                  } catch {
                    /* editable JSON may be temporarily invalid */
                  }
                  return (
                    <div key={i} className="space-y-2 rounded-lg border border-line bg-surface/50 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-semibold">
                          {i + 1}. {item.title}
                        </h4>
                        {applied[i] && <CheckCircle2 size={16} className="shrink-0 text-up" />}
                      </div>
                      <p className="text-xs text-muted">{item.rationale}</p>
                      {mode !== 'incidents' && mode !== 'reports' && (
                        <label className="block text-xs text-muted">
                          Cấu hình (có thể chỉnh JSON trước khi lưu)
                          <textarea
                            spellCheck={false}
                            className={`${control} mt-1 font-mono text-xs`}
                            rows={Math.min(10, Math.max(4, (current.configs?.[i] || '').split('\n').length))}
                            value={current.configs?.[i] || ''}
                            disabled={busy || (mode !== 'requests' && applied[i])}
                            onChange={(e) => patchInput(i, e.target.value)}
                          />
                        </label>
                      )}
                      {mode === 'environments' && Array.isArray(parsed?.variables) && (
                        <div className="space-y-2">
                          {parsed.variables.map((v) => (
                            <label key={v.name} className="block text-xs text-muted">
                              Giá trị {v.name} {v.isSecret ? '(bí mật)' : ''}
                              <input
                                type={v.isSecret ? 'password' : 'text'}
                                autoComplete="off"
                                className={`${control} mt-1`}
                                value={variableValues[`${scopeKey}:${i}:${v.name}`] || ''}
                                onChange={(e) =>
                                  setVariableValues((old) => ({
                                    ...old,
                                    [`${scopeKey}:${i}:${v.name}`]: e.target.value,
                                  }))
                                }
                                placeholder="Nhập giá trị thật tại đây (không gửi AI)"
                                disabled={busy || applied[i]}
                              />
                            </label>
                          ))}
                        </div>
                      )}
                      {mode === 'incidents' || mode === 'reports' ? (
                        <p className="rounded-lg border border-line p-2 text-sm text-ink">
                          {item.config.action}
                        </p>
                      ) : (
                        <button
                          type="button"
                          className={primary}
                          disabled={busy || (mode !== 'requests' && applied[i])}
                          onClick={() => void applyItem(i)}
                        >
                          Áp dụng
                        </button>
                      )}
                    </div>
                  );
                })}
                {current.lastLink && (
                  <Link
                    className="inline-flex items-center gap-2 text-sm font-semibold text-brand"
                    to={current.lastLink}
                    onClick={() => setOpen(false)}
                  >
                    Xem nội dung vừa tạo <Plus size={14} />
                  </Link>
                )}
              </section>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
