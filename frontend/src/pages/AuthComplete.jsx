import { useEffect, useState } from 'react';
import { Navigate, Link, useSearchParams } from 'react-router';
import { useAuth } from '../contexts/AuthContext';
import AuthShell from '../components/auth/AuthShell';
const messages = {
  OAUTH_DENIED: 'Bạn đã hủy xác thực.',
  OAUTH_EXPIRED: 'Phiên xác thực hết hạn, hãy thử lại.',
  OAUTH_INVALID: 'Phiên xác thực không hợp lệ.',
  OAUTH_PROVIDER_ERROR: 'Nhà cung cấp xác thực từ chối yêu cầu.',
  OAUTH_NOT_CONFIGURED: 'Nhà cung cấp chưa được cấu hình.',
  ACCOUNT_LINK_REQUIRED:
    'Email này đã có tài khoản. Hãy đăng nhập bằng phương thức cũ rồi liên kết tại mục Tài khoản.',
  ACCOUNT_ALREADY_LINKED: 'Tài khoản mạng xã hội đã được liên kết với tài khoản khác.',
  OAUTH_FAILED: 'Không thể xác thực. Vui lòng thử lại.',
};
export default function AuthComplete() {
  const [params] = useSearchParams();
  const { status, refreshAccessToken } = useAuth();
  const [state, setState] = useState('waiting');
  const error = params.get('error');
  useEffect(() => {
    if (error) return;
    let active = true;
    refreshAccessToken()
      .then((token) => {
        if (active) setState(token ? 'ok' : 'error');
      })
      .catch(() => {
        if (active) setState('error');
      });
    return () => {
      active = false;
    };
  }, [error, refreshAccessToken]);
  if (!error && state === 'ok' && status === 'authenticated')
    return <Navigate to={params.get('linked') === '1' ? '/account' : '/'} replace />;
  return (
    <AuthShell title="Xác thực tài khoản" subtitle="API Monitor">
      {error || state === 'error' ? (
        <div className="space-y-4">
          <p role="alert" className="rounded-lg border border-down/30 bg-down/10 p-3 text-sm text-down">
            {messages[error] || 'Không thể hoàn tất đăng nhập. Hãy thử lại.'}
          </p>
          <Link className="text-sm font-medium text-brand hover:underline" to="/login">
            Quay lại đăng nhập
          </Link>
        </div>
      ) : (
        <p role="status" className="text-center text-sm text-muted">
          Đang hoàn tất xác thực và tạo phiên đăng nhập...
        </p>
      )}
    </AuthShell>
  );
}
