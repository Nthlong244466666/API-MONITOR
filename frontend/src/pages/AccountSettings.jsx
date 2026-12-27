import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  CalendarDays,
  CheckCircle2,
  GitBranch,
  LockKeyhole,
  Mail,
  Save,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createSocialAuthApi, getSocialProviders, socialProviders } from '../services/socialAuthApi';

const labels = { google: 'Google', github: 'GitHub' };
const control =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm text-ink transition hover:border-brand hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';
const dateLabel = (value) => {
  if (!value) return 'Chưa có thông tin';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Chưa có thông tin'
    : date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

export default function AccountSettings() {
  const { apiFetch, user, refreshAccessToken } = useAuth();
  const socialApi = useMemo(() => createSocialAuthApi(apiFetch), [apiFetch]);
  const [profile, setProfile] = useState(null);
  const [name, setName] = useState('');
  const [accounts, setAccounts] = useState(null);
  const [providers, setProviders] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/auth/me'), socialApi.accounts(), getSocialProviders()])
      .then(([me, linked, available]) => {
        if (!active) return;
        setProfile(me);
        setName(me?.name ?? '');
        setAccounts(linked);
        setProviders(available ?? {});
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Không tải được thông tin tài khoản.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, socialApi]);

  async function saveProfile(event) {
    event.preventDefault();
    const nextName = name.trim();
    if (nextName.length < 2 || nextName.length > 100) {
      setError('Tên hiển thị phải có từ 2 đến 100 ký tự.');
      return;
    }
    if (nextName === profile?.name || busy) return;
    setBusy('profile');
    setError('');
    setNotice('');
    try {
      const updated = await apiFetch('/auth/profile', {
        method: 'PATCH',
        headers: { 'X-API-Monitor-Client': 'web' },
        body: { name: nextName },
      });
      setProfile(updated);
      setName(updated.name);
      setNotice('Đã lưu tên hiển thị.');
      // Refresh the existing session so Sidebar and MobileNav show the new name.
      try {
        await refreshAccessToken();
      } catch {
        setNotice('Đã lưu tên hiển thị. Nếu sidebar chưa đổi, hãy tải lại trang.');
      }
    } catch (err) {
      setError(err?.message || 'Không thể cập nhật tên hiển thị.');
    } finally {
      setBusy('');
    }
  }

  async function updateLink(provider, unlink) {
    if (busy) return;
    setBusy(provider);
    setError('');
    setNotice('');
    try {
      if (unlink) {
        await socialApi.unlink(provider);
        setAccounts(await socialApi.accounts());
        setNotice(`Đã ngắt liên kết ${labels[provider]}.`);
      } else {
        await socialApi.startLink(provider);
      }
    } catch (err) {
      setError(err?.message || 'Không thể thực hiện thao tác.');
    } finally {
      setBusy('');
    }
  }

  const linked = accounts?.linked ?? [];
  const linkedCount = linked.filter((item) => socialProviders.includes(item.provider)).length;
  const email = profile?.email ?? user?.email ?? '';
  const generatedEmail = email.endsWith('@login.api-monitor.invalid');
  const initials = (profile?.name || user?.name || 'U').trim().slice(0, 1).toUpperCase();
  const hasChanges = Boolean(profile && name.trim() !== profile.name);

  return (
    <>
      <PageHeader title="Hồ sơ người dùng" description="Thông tin cá nhân và bảo mật tài khoản" />
      <div className="mx-auto max-w-3xl space-y-5">
        {error && (
          <p role="alert" className="rounded-lg border border-down/30 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg border border-up/30 bg-up/10 p-3 text-sm text-up">
            {notice}
          </p>
        )}
        <section className="rounded-xl border border-line bg-panel p-5 sm:p-6">
          <div className="mb-6 flex items-center gap-4">
            <span
              aria-hidden="true"
              className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand/15 text-xl font-bold text-brand"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-ink">
                {profile?.name || user?.name || 'Tài khoản của bạn'}
              </h2>
              <p className="mt-1 truncate text-sm text-muted">{email}</p>
            </div>
          </div>
          {loading ? (
            <p role="status" className="text-sm text-muted">
              Đang tải hồ sơ...
            </p>
          ) : (
            <form className="space-y-4" onSubmit={saveProfile}>
              <div>
                <label
                  htmlFor="account-display-name"
                  className="mb-2 flex items-center gap-2 text-sm font-medium text-ink"
                >
                  <UserRound size={16} /> Tên hiển thị
                </label>
                <input
                  id="account-display-name"
                  value={name}
                  maxLength={100}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError('');
                  }}
                  disabled={Boolean(busy)}
                  autoComplete="name"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-1 focus-visible:ring-brand disabled:opacity-50"
                />
                <p className="mt-1 text-xs text-muted">
                  Tên hiển thị trong API Monitor. Thay đổi này không ảnh hưởng Workspace hoặc dữ liệu của bạn.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink">
                    <Mail size={16} /> {generatedEmail ? 'Định danh tài khoản' : 'Email'}
                  </p>
                  <div className="min-h-11 break-all rounded-lg border border-line bg-surface/60 px-3 py-2.5 text-sm text-muted">
                    {email || '—'}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {generatedEmail
                      ? 'Định danh nội bộ, không phải email nhận thư.'
                      : 'Chỉ đọc; thay đổi email cần xác minh riêng.'}
                  </p>
                </div>
                <div>
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink">
                    <CalendarDays size={16} /> Ngày tạo tài khoản
                  </p>
                  <div className="min-h-11 rounded-lg border border-line bg-surface/60 px-3 py-2.5 text-sm text-muted">
                    {dateLabel(profile?.createdAt)}
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!hasChanges || Boolean(busy)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Save size={16} /> {busy === 'profile' ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="space-y-4 rounded-xl border border-line bg-panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck size={21} className="mt-0.5 shrink-0 text-brand" />
            <div>
              <h2 className="font-semibold text-ink">Phương thức đăng nhập</h2>
              <p className="mt-1 text-sm text-muted">
                Liên kết ngay hoặc bất kỳ lúc nào sau này. Các phương thức cùng sử dụng một tài khoản, không
                tạo Workspace mới.
              </p>
            </div>
          </div>
          {accounts?.passwordLoginEnabled && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3">
              <span className="flex items-center gap-2 text-sm text-ink">
                <LockKeyhole size={18} /> Email và mật khẩu
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-up">
                <CheckCircle2 size={14} /> Đang hoạt động
              </span>
            </div>
          )}
          {socialProviders.map((provider) => {
            const linkedAccount = linked.find((item) => item.provider === provider);
            const active = Boolean(linkedAccount);
            const lastMethod = active && !accounts?.passwordLoginEnabled && linkedCount === 1;
            const configured = Boolean(providers[provider]);
            return (
              <div
                key={provider}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="text-brand">
                    {provider === 'github' ? (
                      <GitBranch size={19} aria-hidden="true" />
                    ) : (
                      <span className="inline-flex size-5 items-center justify-center font-bold">G</span>
                    )}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-ink">{labels[provider]}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {active
                        ? `Đã liên kết · ${dateLabel(linkedAccount.createdAt)}`
                        : configured
                          ? 'Chưa liên kết'
                          : 'Chưa cấu hình OAuth trên máy chủ'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className={control}
                  disabled={Boolean(busy) || lastMethod || (!active && !configured)}
                  onClick={() => void updateLink(provider, active)}
                  title={lastMethod ? 'Không thể ngắt phương thức đăng nhập cuối cùng' : undefined}
                >
                  {busy === provider ? 'Đang xử lý...' : active ? 'Ngắt liên kết' : 'Liên kết'}
                </button>
              </div>
            );
          })}
          <p className="text-xs text-muted">
            Để giữ an toàn, hệ thống không tự gộp hai tài khoản chỉ vì trùng email. Hãy đăng nhập tài khoản cũ
            trước rồi liên kết ở đây.
          </p>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-5">
          <div>
            <h2 className="font-semibold text-ink">Nhận cảnh báo qua Telegram</h2>
            <p className="mt-1 text-sm text-muted">
              Kết nối Telegram Bot để nhận cảnh báo API DOWN / phục hồi. Telegram không phải phương thức đăng
              nhập.
            </p>
          </div>
          <Link to="/notifications" className={control}>
            Cài đặt thông báo
          </Link>
        </section>
      </div>
    </>
  );
}
