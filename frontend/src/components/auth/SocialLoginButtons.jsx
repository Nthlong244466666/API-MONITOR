import { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { getSocialProviders, startSocialSignIn } from '../../services/socialAuthApi';

const options = [
  { id: 'google', label: 'Google' },
  { id: 'github', label: 'GitHub' },
];
export default function SocialLoginButtons() {
  const [providers, setProviders] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    getSocialProviders()
      .then((data) => {
        if (active) setProviders(data);
      })
      .catch(() => {
        if (active) setProviders({});
      });
    return () => {
      active = false;
    };
  }, []);
  async function choose(provider) {
    setBusy(provider);
    setError('');
    try {
      await startSocialSignIn(provider);
    } catch (err) {
      setError(err?.message || 'Không thể kết nối nhà cung cấp.');
      setBusy('');
    }
  }
  return (
    <div className="mt-6 space-y-3">
      <p className="text-center text-xs text-muted">Hoặc tiếp tục với</p>
      <div className="grid grid-cols-2 gap-2">
        {options.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => choose(id)}
            disabled={!providers?.[id] || !!busy}
            title={!providers?.[id] ? 'Chưa cấu hình trên máy chủ' : label}
            className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-sm text-ink transition hover:border-brand hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand"
          >
            {id === 'google' ? (
              <span className="text-lg font-bold">G</span>
            ) : (
              <GitBranch size={17} aria-hidden="true" />
            )}
            <span>{busy === id ? 'Đang mở...' : label}</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-down/30 bg-down/10 p-3 text-sm text-down">
          {error}
        </p>
      )}
      {providers && !options.some((o) => providers[o.id]) && (
        <p className="text-center text-xs text-muted">
          Đăng nhập nhanh sẽ khả dụng sau khi cấu hình OAuth trong backend.
        </p>
      )}
    </div>
  );
}
