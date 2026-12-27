// API_MONITOR_V45_REPORTS_SUMMARY. No extra refresh button or success banner.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../contexts/AuthContext';
import { createScenariosApi } from '../../services/scenariosApi';
export default function ScenarioReportsSummary() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createScenariosApi(apiFetch), [apiFetch]);
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api
      .summary()
      .then((x) => {
        if (alive) setData(x);
      })
      .catch((e) => {
        if (alive) setError(e?.message || 'Không tải được thống kê Scenario.');
      });
    return () => {
      alive = false;
    };
  }, [api]);
  return (
    <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-ink">Scenario & Regression</h2>
        <Link className="text-sm text-brand hover:underline" to="/testing/scenarios">
          Mở Scenarios
        </Link>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-down">
          {error}
        </p>
      ) : !data ? (
        <p className="text-sm text-muted">Đang tải thống kê Scenario...</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Scenarios', data.totalScenarios],
              ['Lượt hoàn tất', data.completedRuns],
              ['PASS', data.passedRuns],
              ['FAIL', data.failedRuns],
            ].map(([label, value]) => (
              <div className="rounded-lg border border-line p-3" key={label}>
                <p className="text-xs text-muted">{label}</p>
                <p className="mt-1 text-xl font-semibold text-ink">{value}</p>
              </div>
            ))}
          </div>
          {data.recent?.length > 0 && (
            <div className="space-y-1">
              {data.recent.map((x) => (
                <div className="flex justify-between gap-2 border-t border-line/50 py-2 text-xs" key={x.id}>
                  <span className="min-w-0 truncate text-ink">{x.name}</span>
                  <span className={x.status === 'FAILED' ? 'text-down' : 'text-muted'}>
                    {x.status} · {new Date(x.createdAt).toLocaleDateString('vi-VN')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
