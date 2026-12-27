import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../../contexts/AuthContext';
import { createContractsApi } from '../../services/contractsApi';
export default function ContractReportsSummary() {
  const { apiFetch } = useAuth();
  const api = useMemo(() => createContractsApi(apiFetch), [apiFetch]);
  const { pathname } = useLocation();
  const [summary, setSummary] = useState(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      if (!document.hidden && pathname === '/reports')
        api
          .summary()
          .then((x) => {
            if (active) setSummary(x);
          })
          .catch(() => {});
    };
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', load);
    };
  }, [api, pathname]);
  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-ink">Contract Testing</h2>
        <Link to="/contracts" className="text-sm text-brand hover:text-ink">
          Xem Contracts
        </Link>
      </div>
      {summary ? (
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            ['Contracts', summary.contracts],
            ['Lượt kiểm tra / 7 ngày', summary.checks7d],
            ['PASS', summary.passed7d],
            ['FAIL', summary.failed7d],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-line bg-surface px-3 py-3">
              <p className="text-xs text-muted">{label}</p>
              <p className="mt-2 text-xl font-bold text-ink tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">Chưa có thống kê Contract.</p>
      )}
    </section>
  );
}
