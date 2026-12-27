import { controlClasses } from '../components/ui/controlStyles';
import {
  fmt,
  stamp,
  states,
  tone,
  meta,
  Metric,
  Notice,
  AiResult,
  StepDetail,
} from '../components/reports/ReportPanels';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  GitCompareArrows,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import ContractReportsSummary from '../components/contracts/ContractReportsSummary';
import ScenarioReportsSummary from '../components/testing/ScenarioReportsSummary';
import { useAuth } from '../contexts/AuthContext';
import { createReportsApi, getReportsCache, setReportsCache } from '../services/reportsApi';
import { exportReportJson, exportReportCsv, printReport, downloadReportPdf } from '../services/reportsExport';
import { FailureBars, TrendLine } from '../components/reports/ReportsCharts';

const field = controlClasses.reports.input;
const btn = controlClasses.reports.button;
const primary = controlClasses.reports.primary;
export default function Reports() {
  const { apiFetch, user } = useAuth();
  const api = useMemo(() => createReportsApi(apiFetch), [apiFetch]);
  const userKey = user?.id || 'anonymous';
  const [range, setRange] = useState(30);
  const [collectionId, setCollectionId] = useState('');
  const [collections, setCollections] = useState([]);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [overview, setOverview] = useState({ key: null, data: null });
  const [history, setHistory] = useState({ key: null, data: null });
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedForCompare, setSelectedForCompare] = useState([]);
  const [compare, setCompare] = useState(null);
  const [compareError, setCompareError] = useState('');
  const [comparing, setComparing] = useState(false);
  // Each AI action owns its own result, loading and error state.
  const [aiResults, setAiResults] = useState({});
  const [aiBusy, setAiBusy] = useState({});
  const [aiErrors, setAiErrors] = useState({});
  const aiSequence = useRef({});
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportError, setExportError] = useState('');
  const summaryKey = `${userKey}:reports:overview:${range}:${collectionId || 'all'}`;
  const historyKey = `${userKey}:reports:history:${range}:${collectionId || 'all'}:${filterStatus}:${search}:${page}`;
  const current = overview.key === summaryKey ? overview.data : getReportsCache(summaryKey);
  const currentHistory = history.key === historyKey ? history.data : getReportsCache(historyKey);
  const refresh = useCallback(() => setRevision((x) => x + 1), []);
  useEffect(() => {
    let live = true;
    api
      .collections()
      .then((items) => {
        if (live) setCollections(items ?? []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, userKey]);
  useEffect(() => {
    let live = true;
    const cached = getReportsCache(summaryKey);
    setOverview(cached ? { key: summaryKey, data: cached } : { key: summaryKey, data: null });
    setLoading(!cached);
    setError('');
    api
      .overview({ range, collectionId })
      .then((data) => {
        if (!live) return;
        setReportsCache(summaryKey, data);
        setOverview((old) =>
          old.key === summaryKey && JSON.stringify(old.data) === JSON.stringify(data)
            ? old
            : { key: summaryKey, data },
        );
        setError('');
      })
      .catch((e) => {
        if (live) setError(e?.message || 'Không tải được báo cáo.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, summaryKey, range, collectionId, revision]);
  useEffect(() => {
    let live = true;
    const cached = getReportsCache(historyKey);
    setHistory(cached ? { key: historyKey, data: cached } : { key: historyKey, data: null });
    setHistoryLoading(!cached);
    setHistoryError('');
    api
      .history({ range, collectionId, status: filterStatus, search, page, limit: 20 })
      .then((data) => {
        if (!live) return;
        setReportsCache(historyKey, data);
        setHistory({ key: historyKey, data });
      })
      .catch((e) => {
        if (live) setHistoryError(e?.message || 'Không tải được lịch sử.');
      })
      .finally(() => {
        if (live) setHistoryLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, historyKey, range, collectionId, filterStatus, search, page, revision]);
  useEffect(() => {
    setPage(1);
    setSelectedForCompare([]);
    setCompare(null);
    setSelectedId(null);
    setDetail(null);
  }, [userKey, range, collectionId, filterStatus, search]);
  async function openDetail(id) {
    if (selectedId === id) {
      setSelectedId(null);
      setDetail(null);
      return;
    }
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    try {
      setDetail(await api.detail(id));
    } catch (e) {
      setHistoryError(e?.message || 'Không tải được chi tiết Run.');
    } finally {
      setDetailLoading(false);
    }
  }
  function chooseRun(r, checked) {
    setCompare(null);
    setCompareError('');
    setSelectedForCompare((prev) => (checked ? [...prev.slice(-1), r] : prev.filter((x) => x.id !== r.id)));
  }
  async function compareRuns() {
    if (selectedForCompare.length !== 2) return;
    const [a, b] = selectedForCompare;
    if (a.collectionId !== b.collectionId) {
      setCompareError('Chỉ có thể so sánh hai lượt chạy thuộc cùng Collection.');
      return;
    }
    setComparing(true);
    setCompareError('');
    try {
      setCompare(await api.compare(a.id, b.id));
    } catch (e) {
      setCompareError(e?.message || 'Không thể so sánh hai lượt chạy.');
    } finally {
      setComparing(false);
    }
  }
  async function exportPdf() {
    if (!current) return;
    setExportingPdf(true);
    setExportError('');
    try {
      await downloadReportPdf(current, reportAi);
    } catch (e) {
      setExportError(e?.message || 'Không tạo được file PDF.');
    } finally {
      setExportingPdf(false);
    }
  }
  async function exportCsv() {
    if (!current) return;
    setExportingCsv(true);
    setExportError('');
    try {
      const all = await api.exportHistory({ range, collectionId });
      exportReportCsv(current, all.items);
    } catch (e) {
      setExportError(e?.message || 'Không xuất được lịch sử CSV.');
    } finally {
      setExportingCsv(false);
    }
  }
  const aiScope = collectionId ? { scope: 'collection', collectionId, range } : { scope: 'overview', range };
  const aiKey = (payload) => `${userKey}:ai:${JSON.stringify(payload)}`;
  const aiSlot = (payload) =>
    payload.scope === 'compare' ? 'compare' : payload.scope === 'run' ? 'run' : 'report';
  const reportAi = aiResults[aiKey(aiScope)] ?? getReportsCache(aiKey(aiScope));
  async function analyze(payload) {
    const slot = aiSlot(payload),
      key = aiKey(payload);
    const seq = (aiSequence.current[slot] || 0) + 1;
    aiSequence.current[slot] = seq;
    setAiBusy((old) => ({ ...old, [slot]: true }));
    setAiErrors((old) => ({ ...old, [key]: '' }));
    try {
      const result = await api.analyze(payload);
      setReportsCache(key, result);
      if (aiSequence.current[slot] === seq) setAiResults((old) => ({ ...old, [key]: result }));
    } catch (e) {
      if (aiSequence.current[slot] === seq)
        setAiErrors((old) => ({ ...old, [key]: e?.message || 'Không thể phân tích. Vui lòng thử lại.' }));
    } finally {
      if (aiSequence.current[slot] === seq) setAiBusy((old) => ({ ...old, [slot]: false }));
    }
  }
  function aiResultFor(payload) {
    const key = aiKey(payload);
    return aiResults[key] ?? getReportsCache(key);
  }
  return (
    <>
      <PageHeader
        title="Báo cáo kiểm thử"
        description="Thống kê hiệu năng, phân tích lỗi và đề xuất cải thiện dựa trên lịch sử thực thi"
      />
      <ContractReportsSummary />
      <ScenarioReportsSummary />
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-panel p-4">
          <label className="min-w-32 flex-1 space-y-1 text-xs text-muted">
            Khoảng thời gian
            <select className={field} value={range} onChange={(e) => setRange(Number(e.target.value))}>
              <option value={7}>7 ngày</option>
              <option value={30}>30 ngày</option>
              <option value={90}>90 ngày</option>
            </select>
          </label>
          <label className="min-w-40 flex-[2] space-y-1 text-xs text-muted">
            Collection
            <select className={field} value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
              <option value="">Tất cả Collection</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={btn} onClick={refresh}>
            <RefreshCw size={15} /> Đồng bộ
          </button>
          <Link to="/testing" className={btn}>
            Testing Center
          </Link>
        </div>
        {error && <Notice danger>{error}</Notice>}
        {!current && loading ? (
          <div
            role="status"
            className="rounded-xl border border-line bg-panel p-10 text-center text-sm text-muted"
          >
            Đang tải báo cáo lần đầu...
          </div>
        ) : null}
        {current && (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
              {meta.map((m) => (
                <Metric
                  key={m.key}
                  name={m.label}
                  value={current.summary[m.key]}
                  unit={m.unit}
                  Icon={m.icon}
                />
              ))}
            </div>
            {current.sample.truncated && (
              <Notice>
                Chỉ phân tích {fmt(current.sample.analyzed)} trên {fmt(current.sample.totalMatching)} lượt
                chạy gần nhất. Tỷ lệ và xu hướng dưới đây phản ánh mẫu dữ liệu này.
              </Notice>
            )}
            <div className="grid gap-4 xl:grid-cols-2">
              <TrendLine
                points={current.trend}
                field="passRate"
                title="Xu hướng tỷ lệ PASS theo ngày"
                maxValue={100}
              />
              <TrendLine
                points={current.trend}
                field="p95LatencyMs"
                title="Độ trễ P95 theo ngày"
                suffix=" ms"
              />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <FailureBars errors={current.errors} />
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <h3 className="text-sm font-semibold text-ink">Phát hiện tự động</h3>
                {current.insights?.map((n, i) => (
                  <div className="rounded-lg border border-line bg-surface/60 p-3" key={i}>
                    <p className="text-sm font-medium text-ink">{n.title}</p>
                    <p className="mt-1 text-xs text-muted">{n.description}</p>
                  </div>
                ))}
              </section>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <section className="min-w-0 rounded-xl border border-line bg-panel p-4">
                <h3 className="mb-3 font-semibold text-ink">API có độ trễ cao</h3>
                {!current.slowest?.length ? (
                  <p className="text-sm text-muted">Chưa có dữ liệu latency.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="text-muted">
                        <tr>
                          <th className="pb-2 pr-3">Request</th>
                          <th className="pb-2 pr-3">TB</th>
                          <th className="pb-2 pr-3">P95</th>
                          <th className="pb-2">FAIL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.slowest.map((r) => (
                          <tr className="border-t border-line" key={r.requestId}>
                            <td className="max-w-48 truncate py-2 pr-3 text-ink" title={r.name}>
                              {r.name}
                            </td>
                            <td className="py-2 pr-3 tabular-nums text-muted">{fmt(r.avgMs)} ms</td>
                            <td className="py-2 pr-3 tabular-nums text-muted">{fmt(r.p95Ms)} ms</td>
                            <td className="py-2 tabular-nums text-down">{r.failed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
              <section className="min-w-0 rounded-xl border border-line bg-panel p-4">
                <h3 className="mb-3 font-semibold text-ink">Kiểm thử không ổn định (Flaky)</h3>
                {!current.flaky?.length ? (
                  <p className="text-sm text-muted">
                    Chưa phát hiện Request có cả PASS và FAIL trong mẫu (tối thiểu 3 lần chạy).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {current.flaky.map((r) => (
                      <div className="rounded-lg border border-line bg-surface/50 p-3" key={r.requestId}>
                        <p className="truncate text-sm font-medium text-ink" title={r.name}>
                          {r.name}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          PASS {r.passed} · FAIL {r.failed} · Retry {r.retries} · Tỷ lệ FAIL {fmt(r.failRate)}
                          %
                        </p>
                        {r.monitor?.incidentsInPeriod > 0 && (
                          <p className="mt-1 text-xs text-warning">
                            Monitor liên quan: {r.monitor.incidentsInPeriod} sự cố trong kỳ
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
            <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 font-semibold text-ink">
                    <BrainCircuit size={18} className="text-brand" /> Phân tích chuyên sâu bằng AI
                  </h2>
                </div>
                <button
                  className={primary}
                  disabled={aiBusy.report || !current.summary.runs}
                  type="button"
                  onClick={() => analyze(aiScope)}
                >
                  <Sparkles size={16} />
                  {aiBusy.report ? 'Đang phân tích...' : 'Phân tích báo cáo'}
                </button>
              </div>
              {aiErrors[aiKey(aiScope)] && <Notice danger>{aiErrors[aiKey(aiScope)]}</Notice>}
              {reportAi && <AiResult data={reportAi} />}
            </section>
            {exportError && <Notice danger>{exportError}</Notice>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button className={btn} type="button" onClick={() => exportReportJson(current, reportAi)}>
                <Download size={15} /> Xuất JSON
              </button>
              <button className={btn} type="button" disabled={exportingCsv} onClick={() => void exportCsv()}>
                <Download size={15} /> {exportingCsv ? 'Đang xuất CSV...' : 'Xuất CSV'}
              </button>
              <button className={btn} type="button" onClick={() => printReport(current, reportAi)}>
                <FileText size={15} /> In báo cáo
              </button>
              <button className={btn} type="button" disabled={exportingPdf} onClick={() => void exportPdf()}>
                <Download size={15} /> {exportingPdf ? 'Đang tạo PDF...' : 'Tải PDF'}
              </button>
            </div>
          </>
        )}
        <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <h2 className="font-semibold text-ink">Lịch sử thực thi</h2>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-32 flex-1 space-y-1 text-xs text-muted">
              Trạng thái
              <select
                className={field}
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="ALL">Tất cả</option>
                <option value="PASSED">Thành công</option>
                <option value="FAILED">Thất bại</option>
                <option value="CANCELLED">Đã hủy</option>
                <option value="PENDING">Chờ chạy</option>
                <option value="RUNNING">Đang chạy</option>
              </select>
            </label>
            <form
              className="flex min-w-48 flex-[2] gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(searchDraft.trim());
              }}
            >
              <input
                className={field}
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Tìm theo tên Collection"
                aria-label="Tìm Collection trong lịch sử"
              />
              <button className={btn} type="submit">
                <Search size={16} /> Tìm
              </button>
            </form>
          </div>
          {historyError && <Notice danger>{historyError}</Notice>}
          {historyLoading && !currentHistory ? (
            <p className="py-6 text-center text-sm text-muted">Đang tải lịch sử...</p>
          ) : !currentHistory?.items?.length ? (
            <p className="py-5 text-sm text-muted">Không có lượt chạy phù hợp với bộ lọc.</p>
          ) : (
            <div className="space-y-2">
              {currentHistory.items.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface/40 p-3 text-sm"
                >
                  <input
                    aria-label={`Chọn lượt chạy ${stamp(r.createdAt)} để so sánh`}
                    type="checkbox"
                    checked={selectedForCompare.some((x) => x.id === r.id)}
                    onChange={(e) => chooseRun(r, e.target.checked)}
                  />
                  <div className="min-w-32 flex-1">
                    <p className="truncate font-semibold text-ink">{r.collectionName}</p>
                    <p className="text-xs text-muted">
                      {stamp(r.createdAt)} · PASS {r.passed} / FAIL {r.failed} · {fmt(r.durationMs)} ms
                    </p>
                  </div>
                  <span className={`text-xs font-semibold ${tone(r.status)}`}>
                    {states[r.status] ?? r.status}
                  </span>
                  <button className={btn} type="button" onClick={() => void openDetail(r.id)}>
                    {selectedId === r.id ? 'Đóng' : 'Chi tiết'}
                  </button>
                </div>
              ))}
            </div>
          )}
          {detailLoading && <p className="text-xs text-muted">Đang tải chi tiết Run...</p>}
          {selectedId && detail && (
            <>
              <StepDetail run={detail} />
              <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-ink">AI phân tích Run</h3>
                  <button
                    className={btn}
                    type="button"
                    disabled={aiBusy.run}
                    onClick={() => analyze({ scope: 'run', runId: detail.id })}
                  >
                    <Sparkles size={15} />
                    {aiBusy.run ? 'Đang phân tích...' : 'Phân tích lỗi của Run này'}
                  </button>
                </div>
                {aiErrors[aiKey({ scope: 'run', runId: detail.id })] && (
                  <Notice danger>{aiErrors[aiKey({ scope: 'run', runId: detail.id })]}</Notice>
                )}
                {aiResultFor({ scope: 'run', runId: detail.id }) && (
                  <AiResult data={aiResultFor({ scope: 'run', runId: detail.id })} />
                )}
              </section>
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Trang {page} · {fmt(currentHistory?.total ?? 0)} lượt chạy
            </p>
            <div className="flex gap-2">
              <button className={btn} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Trước
              </button>
              <button
                className={btn}
                disabled={!currentHistory?.hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                Tiếp
              </button>
            </div>
          </div>
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={btn}
                disabled={selectedForCompare.length !== 2 || comparing}
                onClick={() => void compareRuns()}
              >
                <GitCompareArrows size={16} />
                {comparing ? 'Đang so sánh...' : 'So sánh 2 lượt đã chọn'}
              </button>
              <span className="text-xs text-muted">Chọn hai Run cùng Collection.</span>
              {selectedForCompare.length > 0 && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setSelectedForCompare([]);
                    setCompare(null);
                  }}
                >
                  <X size={15} /> Bỏ chọn
                </button>
              )}
            </div>
            {compareError && <Notice danger>{compareError}</Notice>}
            {compare && (
              <div className="space-y-2 rounded-xl border border-line bg-surface/60 p-3">
                <p className="text-sm font-semibold text-ink">So sánh: {compare.before.collectionName}</p>
                <p className="text-xs text-muted">
                  PASS: {compare.delta.passed >= 0 ? '+' : ''}
                  {compare.delta.passed} · FAIL: {compare.delta.failed >= 0 ? '+' : ''}
                  {compare.delta.failed} · Thời gian: {compare.delta.durationMs >= 0 ? '+' : ''}
                  {fmt(compare.delta.durationMs)} ms
                </p>
                <div className="space-y-1">
                  {compare.steps.map((s, i) => (
                    <p className="text-xs text-muted" key={s.requestId}>
                      {i + 1}. {s.name}: {states[s.before] ?? s.before ?? '—'} →{' '}
                      {states[s.after] ?? s.after ?? '—'} · {fmt(s.beforeMs)} → {fmt(s.afterMs)} ms
                    </p>
                  ))}
                </div>
                <section className="space-y-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-ink">AI phân tích so sánh</h4>
                    <button
                      className={btn}
                      type="button"
                      disabled={aiBusy.compare}
                      onClick={() =>
                        analyze({ scope: 'compare', left: compare.before.id, right: compare.after.id })
                      }
                    >
                      <Sparkles size={15} />
                      {aiBusy.compare ? 'Đang phân tích...' : 'Phân tích thay đổi'}
                    </button>
                  </div>
                  {aiErrors[
                    aiKey({ scope: 'compare', left: compare.before.id, right: compare.after.id })
                  ] && (
                    <Notice danger>
                      {
                        aiErrors[
                          aiKey({ scope: 'compare', left: compare.before.id, right: compare.after.id })
                        ]
                      }
                    </Notice>
                  )}
                  {aiResultFor({ scope: 'compare', left: compare.before.id, right: compare.after.id }) && (
                    <AiResult
                      data={aiResultFor({
                        scope: 'compare',
                        left: compare.before.id,
                        right: compare.after.id,
                      })}
                    />
                  )}
                </section>
              </div>
            )}
          </div>
        </section>
        <p className="text-xs text-muted">
          Báo cáo được tính từ lịch sử kiểm thử đã lưu. Phân tích AI là giả thuyết và không tự thay đổi hệ
          thống. Chọn “Tải PDF” để lưu file trực tiếp hoặc “In báo cáo” để mở hộp thoại in.
        </p>
      </div>
    </>
  );
}
