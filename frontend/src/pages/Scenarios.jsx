// API_MONITOR_V45_SCENARIOS_UI. Test scenarios extend the existing Testing Center.
import { controlClasses } from '../components/ui/controlStyles';
import TriggerDialog from '../components/testing/TriggerDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowLeft,
  Plus,
  Trash2,
  Play,
  StopCircle,
  Save,
  Download,
  ArrowUp,
  ArrowDown,
  GitCompareArrows,
  ShieldCheck,
  Sparkles,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import PageHeader from '../components/layout/PageHeader';
import { createScenariosApi } from '../services/scenariosApi';
import { createWorkspaceProjectApi } from '../services/workspaceProjectApi';
import { createRequestApi } from '../services/requestApi';
import { createEnvironmentApi } from '../services/environmentApi';
import { createTestingApi } from '../services/testingApi';
import { parseScenarioCsv, parseScenarioRows } from '../services/scenarioData';
import { normalizeAiPreview, applyAiPreview, phaseText } from '../lib/scenarioAiPreview';
const btn = controlClasses.scenarios.button;
const primary = controlClasses.scenarios.primary;
const field = controlClasses.scenarios.input;
const small = 'text-xs text-muted';
const states = {
  PENDING: 'Chờ chạy',
  STARTING: 'Khởi tạo',
  RUNNING: 'Đang chạy',
  PASSED: 'PASS',
  FAILED: 'FAIL',
  CANCELLED: 'Đã hủy',
  SKIPPED: 'Bỏ qua',
};
const date = (x) => (x ? new Date(x).toLocaleString('vi-VN') : '—');
const initial = () => ({ name: '', description: '', steps: [], dataText: '' });
const blankStep = () => ({
  key: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  requestId: '',
  phase: 'TEST',
  urlTemplate: '',
  extractRules: [],
  workflowPolicy: null,
});
const takePayload = (d) => ({
  name: d.name.trim(),
  description: d.description.trim(),
  steps: d.steps.map((s) => ({
    requestId: s.requestId,
    phase: s.phase,
    urlTemplate: s.urlTemplate.trim() || null,
    extractRules: s.extractRules.map((x) => ({ name: x.name.trim(), path: x.path.trim() })),
    workflowPolicy: s.workflowPolicy ?? null,
  })),
  dataRows: parseScenarioRows(d.dataText),
});
const safeFilename = (x) =>
  String(x || 'scenario')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 50);
export default function Scenarios() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createScenariosApi(apiFetch), [apiFetch]);
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const requestApi = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const envApi = useMemo(() => createEnvironmentApi(apiFetch), [apiFetch]);
  const testingApi = useMemo(() => createTestingApi(apiFetch), [apiFetch]);
  const [workspaces, setWorkspaces] = useState([]),
    [projects, setProjects] = useState([]),
    [environments, setEnvironments] = useState([]);
  const [workspaceId, setWorkspaceId] = useState(''),
    [projectId, setProjectId] = useState(''),
    [environmentId, setEnvironmentId] = useState('');
  const [scenarios, setScenarios] = useState([]),
    [selectedId, setSelectedId] = useState(''),
    [editorOpen, setEditorOpen] = useState(false),
    [savedIsDraft, setSavedIsDraft] = useState(true),
    [draft, setDraft] = useState(initial),
    [saved, setSaved] = useState(JSON.stringify(initial()));
  const [requests, setRequests] = useState([]),
    [reqSearch, setReqSearch] = useState(''),
    [runs, setRuns] = useState([]),
    [activeRun, setActiveRun] = useState(null),
    [selectedRun, setSelectedRun] = useState(null),
    [stepRun, setStepRun] = useState(null),
    [analysis, setAnalysis] = useState(null);
  const [aiPrompt, setAiPrompt] = useState(''),
    [aiApproved, setAiApproved] = useState(false),
    [aiPreview, setAiPreview] = useState(null),
    [aiSelection, setAiSelection] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [confirm, setConfirm] = useState(null);
  const aiRequestSeq = useRef(0);
  const [listStamp, setListStamp] = useState(0);
  const busyRun = activeRun && ['PENDING', 'RUNNING'].includes(activeRun.status);
  const dirty = editorOpen && saved !== JSON.stringify(draft);
  const ranks = { SETUP: 0, TEST: 1, TEARDOWN: 2 };
  const phasesOrdered = draft.steps.every(
    (s, i) => i === 0 || ranks[s.phase] >= ranks[draft.steps[i - 1].phase],
  );
  const readyDraft =
    draft.steps.length > 0 &&
    draft.steps.every(
      (s) =>
        s.requestId &&
        s.extractRules.every(
          (x) =>
            /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(x.name) &&
            /^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*$/.test(x.path) &&
            !x.path.split('.').some((k) => ['__proto__', 'constructor', 'prototype'].includes(k)),
        ),
    ) &&
    draft.steps.some((s) => s.phase === 'TEST') &&
    phasesOrdered;
  const validDraft = draft.name.trim().length >= 2 && draft.steps.length <= 30;
  const handleError = (e) => setError(e?.message || 'Thao tác không hoàn tất.');
  const discardAiPreview = () => {
    aiRequestSeq.current += 1;
    setAiPreview(null);
    setAiSelection([]);
  };
  const clearSession = () => {
    discardAiPreview();
    setEditorOpen(false);
    setSelectedId('');
    setSavedIsDraft(true);
    setDraft(initial());
    setSaved(JSON.stringify(initial()));
    setRuns([]);
    setActiveRun(null);
    setSelectedRun(null);
    setAnalysis(null);
    setStepRun(null);
    setError('');
  };
  useEffect(() => {
    let alive = true;
    workspaceApi
      .list()
      .then((x) => {
        if (alive) setWorkspaces(x || []);
      })
      .catch(handleError);
    envApi
      .list()
      .then((x) => {
        if (alive) setEnvironments(Array.isArray(x) ? x : Array.isArray(x?.items) ? x.items : []);
      })
      .catch(handleError);
    return () => {
      alive = false;
    };
  }, [workspaceApi, envApi]);
  useEffect(() => {
    let alive = true;
    setProjects([]);
    if (workspaceId)
      projectApi
        .list(workspaceId)
        .then((xs) => {
          if (alive) setProjects(xs || []);
        })
        .catch((e) => {
          if (alive) handleError(e);
        });
    return () => {
      alive = false;
    };
  }, [projectApi, workspaceId]);
  useEffect(() => {
    let alive = true;
    setScenarios([]);
    if (projectId)
      api
        .list(projectId)
        .then((xs) => {
          if (alive) setScenarios(xs || []);
        })
        .catch((e) => {
          if (alive) handleError(e);
        });
    return () => {
      alive = false;
    };
  }, [api, projectId, listStamp]);
  useEffect(() => {
    let alive = true;
    setRequests([]);
    if (projectId)
      requestApi
        .catalog({ projectId, search: reqSearch, limit: 50, sort: 'nameAsc' })
        .then((r) => {
          if (alive) setRequests(r.items || []);
        })
        .catch((e) => {
          if (alive) handleError(e);
        });
    return () => {
      alive = false;
    };
  }, [requestApi, projectId, reqSearch]);
  const reloadDetails = useCallback(
    async (id) => {
      if (!id) return;
      const [history, stats] = await Promise.all([api.runs(id), api.analysis(id)]);
      setRuns(history);
      setAnalysis(stats);
      const ongoing = history.find((x) => ['PENDING', 'RUNNING'].includes(x.status));
      if (ongoing) setActiveRun(await api.runDetails(ongoing.id));
    },
    [api],
  );
  async function openScenario(id) {
    if (busy) return;
    discardAiPreview();
    setError('');
    setBusy(true);
    try {
      const item = await api.get(id);
      const next = {
        name: item.name,
        description: item.description || '',
        steps: item.steps.map((s, i) => ({
          ...s,
          key: `${s.id || s.requestId}-${i}`,
          urlTemplate: s.urlTemplate || '',
          extractRules: s.extractRules || [],
        })),
        dataText:
          item.dataRows?.length && Object.keys(item.dataRows[0] || {}).length
            ? JSON.stringify(item.dataRows, null, 2)
            : '',
      };
      setEditorOpen(true);
      setSelectedId(id);
      setSavedIsDraft(Boolean(item.isDraft));
      setDraft(next);
      setSaved(JSON.stringify(next));
      setActiveRun(null);
      setSelectedRun(null);
      setStepRun(null);
      await reloadDetails(id);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  function chooseScenario(id) {
    if (dirty) {
      setConfirm({
        title: 'Thay đổi chưa lưu',
        message: 'Chuyển Scenario sẽ bỏ những thay đổi chưa lưu.',
        confirmLabel: 'Bỏ thay đổi',
        onConfirm: () => {
          setConfirm(null);
          void openScenario(id);
        },
      });
    } else void openScenario(id);
  }
  function newScenario() {
    const reset = () => {
      clearSession();
      setEditorOpen(true);
    };
    if (dirty) {
      setConfirm({
        title: 'Thay đổi chưa lưu',
        message: 'Tạo Scenario mới sẽ bỏ những thay đổi chưa lưu.',
        confirmLabel: 'Bỏ thay đổi',
        onConfirm: () => {
          setConfirm(null);
          reset();
        },
      });
    } else reset();
  }
  function changeWorkspace(next) {
    const apply = () => {
      setWorkspaceId(next);
      setProjectId('');
      clearSession();
    };
    if (dirty)
      setConfirm({
        title: 'Scenario chưa lưu',
        message: 'Đổi Workspace sẽ bỏ thay đổi chưa lưu.',
        confirmLabel: 'Bỏ thay đổi',
        onConfirm: () => {
          setConfirm(null);
          apply();
        },
      });
    else apply();
  }
  function changeProject(next) {
    const apply = () => {
      setProjectId(next);
      clearSession();
    };
    if (dirty)
      setConfirm({
        title: 'Scenario chưa lưu',
        message: 'Đổi Project sẽ bỏ thay đổi chưa lưu.',
        confirmLabel: 'Bỏ thay đổi',
        onConfirm: () => {
          setConfirm(null);
          apply();
        },
      });
    else apply();
  }
  function updateStep(i, patch) {
    setDraft((d) => ({ ...d, steps: d.steps.map((s, j) => (i === j ? { ...s, ...patch } : s)) }));
  }
  function moveStep(i, dir) {
    const dest = i + dir;
    if (dest < 0 || dest >= draft.steps.length) return;
    setDraft((d) => {
      const next = [...d.steps];
      [next[i], next[dest]] = [next[dest], next[i]];
      return { ...d, steps: next };
    });
  }
  async function persist() {
    if (busy || !projectId || !validDraft) return;
    setBusy(true);
    setError('');
    try {
      const payload = takePayload(draft);
      if (payload.dataRows.length > 20) throw Error('Tối đa 20 dòng dữ liệu.');
      const result = selectedId
        ? await api.update(selectedId, payload)
        : await api.create({ ...payload, projectId });
      const next = {
        name: result.name,
        description: result.description || '',
        steps: result.steps.map((s, i) => ({
          ...s,
          key: `${s.id || s.requestId}-${i}`,
          urlTemplate: s.urlTemplate || '',
          extractRules: s.extractRules || [],
        })),
        dataText:
          result.dataRows?.length && Object.keys(result.dataRows[0] || {}).length
            ? JSON.stringify(result.dataRows, null, 2)
            : '',
      };
      setEditorOpen(true);
      setSelectedId(result.id);
      setSavedIsDraft(Boolean(result.isDraft));
      setDraft(next);
      setSaved(JSON.stringify(next));
      setListStamp((x) => x + 1);
      await reloadDetails(result.id);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!selectedId || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.remove(selectedId);
      clearSession();
      setListStamp((x) => x + 1);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!selectedId || dirty || busy) return;
    setBusy(true);
    setError('');
    try {
      const x = await api.run(selectedId, environmentId || null);
      setActiveRun(x);
      setSelectedRun(x);
      await reloadDetails(selectedId);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  function startRun() {
    const unsafe = draft.steps.some((s) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(requests.find((r) => r.id === s.requestId)?.method),
    );
    if (unsafe)
      setConfirm({
        title: 'Xác nhận chạy API có thay đổi dữ liệu',
        message:
          'Scenario có thể gửi POST/PUT/PATCH/DELETE tới API thật hoặc Mock Server. Dữ liệu có thể bị tạo, sửa hoặc xóa. Chỉ chạy trên môi trường kiểm thử phù hợp.',
        confirmLabel: 'Chạy Scenario',
        onConfirm: () => {
          setConfirm(null);
          void run();
        },
      });
    else void run();
  }
  async function cancelRun() {
    if (!activeRun) return;
    setBusy(true);
    try {
      setActiveRun(await api.cancel(activeRun.id));
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  async function baseline(id) {
    if (!selectedId) return;
    setBusy(true);
    setError('');
    try {
      await api.baseline(selectedId, id);
      await reloadDetails(selectedId);
      if (selectedRun?.id === id) setSelectedRun(await api.runDetails(id));
      setListStamp((x) => x + 1);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }
  async function selectHistory(id) {
    setError('');
    try {
      const r = await api.runDetails(id);
      setSelectedRun(r);
      setStepRun(null);
    } catch (e) {
      handleError(e);
    }
  }
  async function inspectStepRun(testRunId) {
    if (!testRunId) return;
    try {
      setStepRun(await testingApi.getRun(testRunId));
    } catch (e) {
      handleError(e);
    }
  }
  async function download() {
    if (!selectedId) return;
    try {
      const result = await api.report(selectedId);
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `api-monitor-scenario-${safeFilename(draft.name)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      handleError(e);
    }
  }
  async function generateAi() {
    if (!projectId || !editorOpen || !aiApproved || busy) return;
    const seq = ++aiRequestSeq.current;
    setAiPreview(null);
    setAiSelection([]);
    setBusy(true);
    setError('');
    try {
      const result = await api.generate(projectId, aiPrompt);
      if (seq !== aiRequestSeq.current) return;
      const proposal = normalizeAiPreview(result, projectId, selectedId);
      setAiPreview(proposal);
      setAiSelection(proposal.steps.map((_, i) => i));
    } catch (e) {
      if (seq === aiRequestSeq.current) handleError(e);
    } finally {
      setBusy(false);
    }
  }
  function applyPreview(mode) {
    if (!aiPreview || aiPreview.projectId !== projectId || aiPreview.scenarioId !== selectedId) return;
    const commit = () => {
      try {
        const steps = applyAiPreview(draft.steps, aiPreview.steps, aiSelection, mode);
        setDraft((d) => ({ ...d, steps }));
        discardAiPreview();
        setError('');
      } catch (e) {
        handleError(e);
      }
    };
    if (mode === 'replace' && draft.steps.length) {
      setConfirm({
        title: 'Thay thế các bước đang soạn?',
        message:
          'Các bước hiện có (bao gồm URL Template và quy tắc trích xuất biến) sẽ bị thay bằng những bước AI đã chọn. Tên, mô tả và Dataset không đổi. Thao tác chưa tự lưu; có thể bỏ thay đổi bằng cách tải lại Scenario đã lưu.',
        confirmLabel: 'Thay các bước',
        onConfirm: () => {
          setConfirm(null);
          commit();
        },
      });
    } else commit();
  }
  function toggleAiSuggestion(i) {
    setAiSelection((old) =>
      old.includes(i) ? old.filter((x) => x !== i) : [...old, i].sort((a, b) => a - b),
    );
  }
  async function importData(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 32000) {
      setError('File giới hạn 32 KB.');
      return;
    }
    try {
      const raw = await file.text();
      const rows = file.name.toLowerCase().endsWith('.csv') ? parseScenarioCsv(raw) : parseScenarioRows(raw);
      if (rows.length > 20) throw Error('Tối đa 20 dòng dữ liệu.');
      setDraft((d) => ({ ...d, dataText: JSON.stringify(rows, null, 2) }));
      setError('');
    } catch (err) {
      handleError(err);
    }
  }
  useEffect(() => {
    if (!activeRun || !['PENDING', 'RUNNING'].includes(activeRun.status)) return;
    let alive = true;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const r = await api.runDetails(activeRun.id);
        if (!alive) return;
        setActiveRun(r);
        setSelectedRun((old) => (old?.id === r.id ? r : old));
        if (!['PENDING', 'RUNNING'].includes(r.status)) {
          await reloadDetails(selectedId);
        }
      } catch (e) {
        if (alive) handleError(e);
      }
    };
    const timer = setInterval(() => void poll(), 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [api, activeRun?.id, activeRun?.status, selectedId, reloadDetails]);
  return (
    <>
      <PageHeader
        title="Scenarios & Regression"
        description="Kiểm thử quy trình nhiều bước, dữ liệu lặp và phát hiện lỗi hồi quy"
      />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link className="inline-flex items-center gap-2 text-sm text-muted hover:text-brand" to="/testing">
            <ArrowLeft size={16} /> Về Testing Center
          </Link>
          <span className={small}>Dùng chung Test Collection Runner, Assertions và Contracts</span>
        </div>
        {error && (
          <div role="alert" className="rounded-lg border border-down/50 bg-down/10 p-3 text-sm text-down">
            {error}
          </div>
        )}
        <section className="grid gap-3 rounded-xl border border-line bg-panel p-4 md:grid-cols-3">
          <label className="space-y-1 text-xs text-muted">
            Workspace
            <select className={field} value={workspaceId} onChange={(e) => changeWorkspace(e.target.value)}>
              <option value="">Chọn Workspace</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">
            Project
            <select
              className={field}
              value={projectId}
              disabled={!workspaceId}
              onChange={(e) => changeProject(e.target.value)}
            >
              <option value="">Chọn Project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">
            Environment (tùy chọn)
            <select
              className={field}
              value={environmentId}
              onChange={(e) => setEnvironmentId(e.target.value)}
            >
              <option value="">Không dùng Environment</option>
              {environments.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </section>
        {projectId && (
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(245px,0.7fr)_minmax(0,2fr)]">
            <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-ink">Scenarios ({scenarios.length})</h2>
                <button type="button" className={btn} onClick={newScenario}>
                  <Plus size={15} /> Tạo mới
                </button>
              </div>
              {scenarios.length === 0 ? (
                <p className="py-5 text-center text-sm text-muted">
                  Chưa có Scenario. Nhấn <strong>Tạo mới</strong> để bắt đầu.
                </p>
              ) : (
                <div className="space-y-2">
                  {scenarios.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => chooseScenario(item.id)}
                      className={`w-full rounded-lg border px-3 py-3 text-left transition ${selectedId === item.id ? 'border-brand bg-brand/10' : 'border-line bg-surface/70 hover:border-brand/50'}`}
                    >
                      <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
                      <span className={small}>
                        {!Array.isArray(item.stepsMeta) || item.stepsMeta.length === 0
                          ? 'Bản nháp'
                          : 'Sẵn sàng'}{' '}
                        · {item._count?.runs || 0} lần chạy
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
            {!editorOpen ? (
              <section className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-panel/70 p-8 text-center">
                <div className="rounded-xl bg-brand/10 p-3 text-brand">
                  <Plus size={26} />
                </div>
                <h2 className="text-base font-semibold text-ink">Kịch bản kiểm thử</h2>
                <p className="max-w-sm text-sm leading-6 text-muted">
                  Chọn Scenario ở bên trái để chỉnh sửa hoặc nhấn <strong>Tạo mới</strong>. Bạn có thể lưu bản
                  nháp chỉ với tên và hoàn thiện các bước sau.
                </p>
              </section>
            ) : (
              <div className="min-w-0 space-y-4">
                <section className="space-y-4 rounded-xl border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-ink">
                        {selectedId ? 'Chỉnh sửa Scenario' : 'Tạo Scenario'}
                      </h2>
                      <p className={small}>
                        {!readyDraft ? 'Bản nháp · Chưa sẵn sàng chạy' : 'Có thể chạy sau khi lưu'}
                        {dirty ? ' · Có thay đổi chưa lưu' : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {selectedId && (
                        <button
                          type="button"
                          className={btn}
                          disabled={busy || busyRun}
                          onClick={() =>
                            setConfirm({
                              title: 'Xóa Scenario',
                              message:
                                'Xóa vĩnh viễn Scenario, Collection nội bộ và lịch sử chạy liên quan. Không thể hoàn tác.',
                              confirmLabel: 'Xóa',
                              danger: true,
                              onConfirm: () => {
                                setConfirm(null);
                                void remove();
                              },
                            })
                          }
                        >
                          <Trash2 size={16} /> Xóa
                        </button>
                      )}
                      <button
                        type="button"
                        className={primary}
                        disabled={!validDraft || busy || busyRun || Boolean(selectedId && !dirty)}
                        onClick={() => void persist()}
                      >
                        <Save size={16} /> {readyDraft ? 'Lưu' : 'Lưu bản nháp'}
                      </button>
                    </div>
                  </div>
                  <label className="block space-y-1 text-xs text-muted">
                    Tên Scenario
                    <input
                      className={field}
                      value={draft.name}
                      maxLength={120}
                      onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                      placeholder="Tên Scenario"
                    />
                  </label>
                  <label className="block space-y-1 text-xs text-muted">
                    Mô tả
                    <textarea
                      className={field}
                      rows={2}
                      value={draft.description}
                      maxLength={500}
                      onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                      placeholder="Mục tiêu kiểm thử"
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        Các bước kiểm thử ({draft.steps.length}/30)
                      </h3>
                      <p className={small}>
                        Setup → Test → Teardown. Bước chưa hoàn thiện vẫn lưu được dưới dạng bản nháp.
                      </p>
                      {!phasesOrdered && (
                        <p className="text-xs text-down">
                          Sắp xếp lại các bước theo Setup → Test → Teardown trước khi lưu.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      className={btn}
                      disabled={draft.steps.length >= 30 || busyRun}
                      onClick={() => setDraft((d) => ({ ...d, steps: [...d.steps, blankStep()] }))}
                    >
                      <Plus size={15} /> Thêm bước
                    </button>
                  </div>
                  {draft.steps.length === 0 && (
                    <div className="rounded-lg border border-dashed border-line bg-surface/60 px-4 py-5 text-center text-sm text-muted">
                      Chưa có bước nào. Bạn có thể lưu tên Scenario trước, rồi nhấn <strong>Thêm bước</strong>{' '}
                      khi sẵn sàng.
                    </div>
                  )}
                  <label className="block space-y-1 text-xs text-muted">
                    Tìm API Request
                    <input
                      className={field}
                      type="search"
                      value={reqSearch}
                      onChange={(e) => setReqSearch(e.target.value)}
                      placeholder="Tìm trong Project để chọn Request"
                    />
                  </label>
                  <div className="space-y-2">
                    {draft.steps.map((step, i) => (
                      <div
                        key={step.key}
                        className="space-y-2 rounded-lg border border-line bg-surface/60 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-muted">Bước {i + 1}</span>
                          <div className="flex items-center gap-1">
                            <button
                              className={btn}
                              type="button"
                              aria-label={`Di chuyển bước ${i + 1} lên`}
                              disabled={!i}
                              onClick={() => moveStep(i, -1)}
                            >
                              <ArrowUp size={15} />
                            </button>
                            <button
                              className={btn}
                              type="button"
                              aria-label={`Di chuyển bước ${i + 1} xuống`}
                              disabled={i === draft.steps.length - 1}
                              onClick={() => moveStep(i, 1)}
                            >
                              <ArrowDown size={15} />
                            </button>
                            <button
                              className={btn}
                              type="button"
                              aria-label={`Xóa bước ${i + 1}`}
                              onClick={() =>
                                setDraft((d) => ({ ...d, steps: d.steps.filter((_, n) => n !== i) }))
                              }
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_135px]">
                          <label className="block space-y-1 text-xs text-muted">
                            Request
                            <select
                              className={field}
                              value={step.requestId}
                              onChange={(e) => updateStep(i, { requestId: e.target.value })}
                            >
                              <option value="">Chọn Request</option>
                              {step.requestId && !requests.some((r) => r.id === step.requestId) && (
                                <option value={step.requestId}>Request đã chọn</option>
                              )}
                              {requests.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.method} · {r.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block space-y-1 text-xs text-muted">
                            Vai trò
                            <select
                              className={field}
                              value={step.phase}
                              onChange={(e) => updateStep(i, { phase: e.target.value })}
                            >
                              <option value="SETUP">Setup</option>
                              <option value="TEST">Test</option>
                              <option value="TEARDOWN">Teardown</option>
                            </select>
                          </label>
                        </div>
                        <details className="border-t border-line/60 pt-2">
                          <summary className="cursor-pointer text-xs text-muted">
                            Variable Chaining / URL Template
                          </summary>
                          <div className="mt-2 space-y-2">
                            <label className="block space-y-1 text-xs text-muted">
                              URL Template (tùy chọn)
                              <input
                                className={field}
                                value={step.urlTemplate}
                                maxLength={2048}
                                onChange={(e) => updateStep(i, { urlTemplate: e.target.value })}
                                placeholder="Dùng {{variable}} để thay biến"
                              />
                            </label>
                            <div className="flex items-center justify-between">
                              <span className={small}>Lấy biến từ JSON Response của bước này</span>
                              <button
                                type="button"
                                className={btn}
                                disabled={step.extractRules.length >= 5}
                                onClick={() =>
                                  updateStep(i, {
                                    extractRules: [...step.extractRules, { name: '', path: '' }],
                                  })
                                }
                              >
                                <Plus size={14} /> Biến
                              </button>
                            </div>
                            {step.extractRules.map((rule, j) => (
                              <div key={j} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                                <input
                                  className={field}
                                  value={rule.name}
                                  placeholder="Tên biến"
                                  onChange={(e) =>
                                    updateStep(i, {
                                      extractRules: step.extractRules.map((v, k) =>
                                        j === k ? { ...v, name: e.target.value } : v,
                                      ),
                                    })
                                  }
                                />
                                <input
                                  className={field}
                                  value={rule.path}
                                  placeholder="JSON Path (vd: data.id)"
                                  onChange={(e) =>
                                    updateStep(i, {
                                      extractRules: step.extractRules.map((v, k) =>
                                        j === k ? { ...v, path: e.target.value } : v,
                                      ),
                                    })
                                  }
                                />
                                <button
                                  type="button"
                                  className={btn}
                                  aria-label="Xóa biến"
                                  onClick={() =>
                                    updateStep(i, {
                                      extractRules: step.extractRules.filter((_, k) => k !== j),
                                    })
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ))}
                          </div>
                        </details>
                      </div>
                    ))}
                  </div>
                  {draft.steps.some((s) => s.phase === 'TEARDOWN') && (
                    <p className={small}>
                      Teardown được thử thực thi sau lỗi thường gặp, nhưng không chạy tiếp sau khi người dùng
                      hủy lượt kiểm thử hoặc máy chủ dừng.
                    </p>
                  )}
                </section>
                <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-ink">Data-Driven Testing</h2>
                      <p className={small}>
                        Mỗi dòng tạo một lượt chạy đầy đủ, các biến dùng dạng {'{{variable}}'} trong Request.
                        Tối đa 20 dòng.
                      </p>
                    </div>
                    <label className={btn}>
                      <Upload size={16} /> Nhập CSV/JSON
                      <input
                        type="file"
                        accept=".csv,.json,text/csv,application/json"
                        className="sr-only"
                        onChange={(e) => void importData(e)}
                      />
                    </label>
                  </div>
                  <label className="block space-y-1 text-xs text-muted">
                    Dữ liệu lặp (mảng JSON, để trống = 1 lượt)
                    <textarea
                      className={`${field} font-mono text-xs`}
                      rows={5}
                      spellCheck={false}
                      value={draft.dataText}
                      onChange={(e) => setDraft((d) => ({ ...d, dataText: e.target.value }))}
                      placeholder="Nhập dữ liệu JSON hoặc tải CSV/JSON"
                    />
                  </label>
                  <p className={small}>
                    Dữ liệu được mã hóa khi lưu. Không nhập token, password hoặc API key vào Dataset; dùng
                    Environments cho dữ liệu bí mật.
                  </p>
                </section>
                <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                  <div className="flex items-center gap-2">
                    <Sparkles size={17} className="text-brand" />
                    <h2 className="font-semibold text-ink">AI đề xuất kịch bản</h2>
                  </div>
                  <p className={small}>
                    AI chỉ nhận mô tả và HTTP Method dưới dạng chỉ số ẩn danh. Không gửi URL, headers, body
                    hay Dataset. Kết quả chỉ để xem trước, không tự điền, lưu hoặc chạy API.
                  </p>
                  <textarea
                    className={field}
                    rows={2}
                    maxLength={600}
                    value={aiPrompt}
                    onChange={(e) => {
                      setAiPrompt(e.target.value);
                      discardAiPreview();
                    }}
                    placeholder="Mô tả luồng nghiệp vụ cần kiểm thử"
                  />
                  <label className="flex items-start gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={aiApproved}
                      onChange={(e) => setAiApproved(e.target.checked)}
                    />{' '}
                    Tôi xác nhận mô tả không chứa dữ liệu nhạy cảm và đồng ý gửi mô tả để tạo đề xuất.
                  </label>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className={btn}
                      disabled={!aiApproved || aiPrompt.trim().length < 10 || busy}
                      onClick={() => void generateAi()}
                    >
                      <Sparkles size={15} /> {busy ? 'Đang xử lý...' : 'Tạo đề xuất'}
                    </button>
                  </div>
                  {aiPreview && aiPreview.projectId === projectId && aiPreview.scenarioId === selectedId && (
                    <div
                      role="region"
                      aria-label="Xem trước đề xuất AI"
                      className="space-y-3 rounded-xl border border-brand/40 bg-surface/60 p-3 sm:p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-ink">Xem trước đề xuất AI</h3>
                          <p className={small}>
                            Đã chọn {aiSelection.length}/{aiPreview.steps.length} bước. Bỏ chọn bước không phù
                            hợp trước khi áp dụng.
                          </p>
                        </div>
                        <button type="button" className={btn} onClick={discardAiPreview}>
                          Bỏ đề xuất
                        </button>
                      </div>
                      <div
                        className="max-h-72 space-y-2 overflow-y-auto"
                        aria-label="Danh sách bước được AI đề xuất"
                      >
                        {aiPreview.steps.map((suggestion, i) => (
                          <label
                            key={i}
                            className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-panel/60 p-3 text-sm hover:border-brand/50"
                          >
                            <input
                              type="checkbox"
                              className="mt-1 shrink-0"
                              checked={aiSelection.includes(i)}
                              onChange={() => toggleAiSuggestion(i)}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium text-ink">
                                {i + 1}. {suggestion.method ? suggestion.method + ' · ' : ''}
                                {suggestion.requestName ||
                                  requests.find((r) => r.id === suggestion.requestId)?.name ||
                                  `Request ${i + 1}`}
                              </span>
                              <span className={small}>{phaseText[suggestion.phase]}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <p className={small}>
                        Chỉ cập nhật các bước sau khi bạn nhấn Áp dụng. Mọi thay đổi vẫn cần bấm{' '}
                        <strong>Lưu</strong> hoặc <strong>Lưu bản nháp</strong>.
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        {draft.steps.length > 0 && (
                          <button
                            type="button"
                            className={btn}
                            disabled={!aiSelection.length || busy}
                            onClick={() => applyPreview('replace')}
                          >
                            Thay thế toàn bộ bước
                          </button>
                        )}
                        <button
                          type="button"
                          className={primary}
                          disabled={
                            !aiSelection.length || busy || draft.steps.length + aiSelection.length > 30
                          }
                          title={
                            draft.steps.length + aiSelection.length > 30
                              ? 'Vượt giới hạn 30 bước; bỏ chọn bớt hoặc chọn thay thế'
                              : ''
                          }
                          onClick={() => applyPreview('append')}
                        >
                          {draft.steps.length ? 'Thêm các bước đã chọn' : 'Áp dụng đề xuất'}
                        </button>
                      </div>
                      {draft.steps.length + aiSelection.length > 30 && (
                        <p role="alert" className="text-xs text-warning">
                          Nếu thêm sẽ vượt 30 bước. Hãy bỏ chọn bớt hoặc chọn thay thế toàn bộ.
                        </p>
                      )}
                    </div>
                  )}
                </section>
                {selectedId && (
                  <>
                    <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-semibold text-ink">Scenario Runner</h2>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={btn} onClick={() => void download()}>
                            <Download size={15} /> Xuất báo cáo
                          </button>
                          {busyRun ? (
                            <button
                              type="button"
                              className={btn}
                              disabled={busy}
                              onClick={() => void cancelRun()}
                            >
                              <StopCircle size={15} /> Hủy chạy
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={primary}
                              disabled={busy || Boolean(dirty) || savedIsDraft}
                              title={
                                savedIsDraft
                                  ? 'Hoàn thiện ít nhất một bước TEST rồi lưu trước khi chạy'
                                  : dirty
                                    ? 'Lưu thay đổi trước khi chạy'
                                    : ''
                              }
                              onClick={startRun}
                            >
                              <Play size={15} /> Chạy Scenario
                            </button>
                          )}
                        </div>
                      </div>
                      {savedIsDraft ? (
                        <p className={small}>
                          Scenario đang được lưu dưới dạng bản nháp. Thêm ít nhất một bước TEST hợp lệ, lưu
                          lại rồi mới có thể chạy.
                        </p>
                      ) : (
                        dirty && (
                          <p className={small}>
                            Lưu thay đổi trước khi chạy để bảo đảm đúng phiên bản Scenario.
                          </p>
                        )
                      )}
                      {activeRun && (
                        <div className="rounded-lg border border-line bg-surface/70 p-3 text-sm">
                          <strong>{states[activeRun.status] || activeRun.status}</strong>
                          <span className="ml-3 text-xs text-muted">
                            {activeRun.iterations?.filter((x) =>
                              ['PASSED', 'FAILED', 'CANCELLED'].includes(x.status),
                            ).length || 0}
                            /{activeRun.rowCount} lượt dữ liệu
                          </span>
                        </div>
                      )}
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg border border-line p-3">
                          <span className={small}>Số lượt chạy</span>
                          <p className="text-xl font-semibold text-ink">{runs.length}</p>
                        </div>
                        <div className="rounded-lg border border-line p-3">
                          <span className={small}>Lượt PASS</span>
                          <p className="text-xl font-semibold text-ink">
                            {runs.filter((x) => x.status === 'PASSED').length}
                          </p>
                        </div>
                        <div className="rounded-lg border border-line p-3">
                          <span className={small}>Lượt FAIL</span>
                          <p className="text-xl font-semibold text-ink">
                            {runs.filter((x) => x.status === 'FAILED').length}
                          </p>
                        </div>
                      </div>
                      {runs.length === 0 ? (
                        <p className={small}>
                          Chưa có lượt chạy. Sau khi lưu Scenario, chọn Chạy để thực thi qua Testing Center.
                        </p>
                      ) : (
                        <div className="max-h-64 space-y-2 overflow-y-auto">
                          {runs.map((r) => (
                            <div
                              key={r.id}
                              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 ${selectedRun?.id === r.id ? 'border-brand/60' : 'border-line'}`}
                            >
                              <button
                                type="button"
                                className="min-w-0 text-left text-sm text-ink hover:text-brand"
                                onClick={() => void selectHistory(r.id)}
                              >
                                {states[r.status] || r.status} · {date(r.createdAt)}
                                <span className="block text-xs text-muted">{r.rowCount} lượt dữ liệu</span>
                              </button>
                              <div className="flex gap-2">
                                {['PASSED', 'FAILED'].includes(r.status) && (
                                  <button
                                    type="button"
                                    className={btn}
                                    disabled={busy}
                                    onClick={() =>
                                      setConfirm({
                                        title: 'Đặt Regression Baseline',
                                        message:
                                          'Dùng trạng thái PASS/FAIL của lượt chạy này làm mốc để phát hiện lỗi mới và lỗi được khắc phục. Không lưu nội dung response hay token.',
                                        confirmLabel: 'Đặt Baseline',
                                        onConfirm: () => {
                                          setConfirm(null);
                                          void baseline(r.id);
                                        },
                                      })
                                    }
                                  >
                                    <ShieldCheck size={15} /> Baseline
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {selectedRun && (
                        <div className="space-y-3 rounded-lg border border-line bg-surface/60 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-ink">Chi tiết lượt chạy</h3>
                            <span className={small}>{states[selectedRun.status] || selectedRun.status}</span>
                          </div>
                          {selectedRun.iterations?.map((row) => (
                            <div
                              key={row.id}
                              className="flex flex-wrap items-center justify-between gap-2 border-b border-line/50 py-2 text-sm"
                            >
                              <span>
                                Dữ liệu #{row.rowIndex + 1} · {states[row.status] || row.status}
                              </span>
                              {row.testRunId && (
                                <button
                                  type="button"
                                  className={btn}
                                  onClick={() => void inspectStepRun(row.testRunId)}
                                >
                                  Xem các bước
                                </button>
                              )}
                            </div>
                          ))}
                          {stepRun && (
                            <div className="space-y-1 rounded-lg border border-line p-2">
                              {stepRun.steps?.map((s, i) => (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
                                  key={s.id}
                                >
                                  <span>
                                    {i + 1}. {s.method} · {s.name}
                                  </span>
                                  <span className={s.status === 'FAILED' ? 'text-down' : 'text-muted'}>
                                    {states[s.status] || s.status} {s.errorCode ? `· ${s.errorCode}` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          {selectedRun.comparison && (
                            <div className="space-y-2 rounded-lg border border-line p-3">
                              <h4 className="flex items-center gap-2 text-sm font-semibold">
                                <GitCompareArrows size={15} /> Regression Comparison
                              </h4>
                              {!selectedRun.comparison.comparable ? (
                                <p className={small}>
                                  {selectedRun.comparison.reason === 'NO_BASELINE'
                                    ? 'Chưa đặt Baseline.'
                                    : 'Dữ liệu hoặc định nghĩa đã thay đổi; không so sánh như cùng điều kiện.'}
                                </p>
                              ) : (
                                <div className="grid grid-cols-3 gap-2 text-center">
                                  <div>
                                    <strong className="block text-lg text-down">
                                      {selectedRun.comparison.newFailures}
                                    </strong>
                                    <span className={small}>Lỗi mới</span>
                                  </div>
                                  <div>
                                    <strong className="block text-lg text-up">
                                      {selectedRun.comparison.fixed}
                                    </strong>
                                    <span className={small}>Đã khắc phục</span>
                                  </div>
                                  <div>
                                    <strong className="block text-lg text-muted">
                                      {selectedRun.comparison.unchangedFailures}
                                    </strong>
                                    <span className={small}>Lỗi còn lại</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                    {analysis && (
                      <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                        <h2 className="font-semibold text-ink">Coverage & Flaky Detection</h2>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-line p-3">
                            <span className={small}>Request Coverage trong Project</span>
                            <p className="text-xl font-semibold">{analysis.coverage?.percent ?? 0}%</p>
                            <span className={small}>
                              {analysis.coverage?.coveredRequests ?? 0}/
                              {analysis.coverage?.projectRequests ?? 0} Requests
                            </span>
                          </div>
                          <div className="rounded-lg border border-line p-3">
                            <span className={small}>Requests gắn Contract</span>
                            <p className="text-xl font-semibold">
                              {analysis.coverage?.contractBoundRequests ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-line p-3">
                            <span className={small}>Các bước đã chạy</span>
                            <p className="text-xl font-semibold">{analysis.coverage?.executedSteps ?? 0}</p>
                          </div>
                        </div>
                        <p className={small}>
                          Coverage phản ánh Requests trong Scenario; không phải code coverage hoặc toàn bộ
                          nhánh OpenAPI.
                        </p>
                        {analysis.flaky?.length ? (
                          <div className="space-y-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold text-warning">
                              <AlertTriangle size={16} /> Nghi ngờ flaky ({analysis.flaky.length})
                            </h3>
                            {analysis.flaky.map((x, i) => (
                              <p key={x.key} className="rounded-lg border border-line p-2 text-xs text-muted">
                                Vị trí kiểm thử #{i + 1}: {x.passed} PASS, {x.failed} FAIL trong{' '}
                                {x.observations} quan sát có cùng kịch bản/dataset. Cần kiểm tra thêm điều
                                kiện môi trường.
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className={small}>
                            Chưa có đủ bằng chứng một bước lúc PASS lúc FAIL với cùng kịch bản và dataset.
                          </p>
                        )}
                      </section>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {confirm && (
        <TriggerDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          danger={confirm.danger}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}
