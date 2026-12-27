import { useEffect, useMemo, useState } from 'react';
import { GitBranch, RotateCcw, Timer, ShieldAlert } from 'lucide-react';

const field =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand';
const label = 'block space-y-1 text-xs text-muted';
const defaultPolicy = () => ({
  condition: null,
  delayMs: 0,
  retry: {
    maxRetries: 0,
    baseDelayMs: 400,
    retryOn: ['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429'],
    allowUnsafe: false,
  },
  onFailure: 'INHERIT',
});
const OPTIONS = [
  ['TIMEOUT', 'Timeout'],
  ['NETWORK', 'Lỗi mạng'],
  ['HTTP_5XX', 'HTTP 5xx'],
  ['HTTP_429', 'HTTP 429'],
  ['ASSERTION_FAILED', 'Assertion thất bại'],
];
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const numericOperators = ['LT', 'LTE', 'GT', 'GTE'];

// Cho phép xóa hết số khi đang sửa. Chỉ cập nhật policy khi số hợp lệ,
// và chuẩn hóa khi blur. Mũi tên number input vẫn hoạt động bình thường.
function EditableNumber({ value, min, max, step, onChange }) {
  const [text, setText] = useState(String(value ?? min));
  useEffect(() => {
    setText(String(value ?? min));
  }, [value, min]);
  function change(event) {
    const raw = event.target.value;
    setText(raw);
    if (raw.trim() === '') return;
    const next = Number(raw);
    if (Number.isInteger(next) && next >= min && next <= max) onChange(next);
  }
  function commit() {
    const parsed = text.trim() === '' ? min : Number(text);
    const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : min;
    setText(String(next));
    onChange(next);
  }
  return (
    <input
      className={field}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={change}
      onBlur={commit}
    />
  );
}

export function hasAdvancedWorkflow(policy) {
  if (!policy) return false;
  return Boolean(
    policy.condition ||
      policy.delayMs ||
      policy.retry?.maxRetries ||
      (policy.onFailure && policy.onFailure !== 'INHERIT'),
  );
}

export function WorkflowPreview({ steps }) {
  return (
    <details className="rounded-xl border border-line bg-surface/50 p-3 text-sm">
      <summary className="cursor-pointer select-none font-medium text-brand">
        Xem trước quy trình ({steps.length} bước)
      </summary>
      <ol className="mt-3 space-y-2">
        {steps.map((step, i) => (
          <li
            key={step.requestId}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2"
          >
            <span className="rounded-md bg-brand/15 px-2 py-1 text-xs font-semibold text-brand">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">
              {step.method || 'API'} · {step.name || 'Request'}
            </span>
            {step.workflowPolicy?.condition && (
              <span className="rounded bg-brand/10 px-2 py-1 text-xs text-brand">
                Nếu {step.workflowPolicy.condition.variable} {step.workflowPolicy.condition.operator}
              </span>
            )}
            {step.workflowPolicy?.delayMs > 0 && (
              <span className="text-xs text-muted">Đợi {step.workflowPolicy.delayMs} ms</span>
            )}
            {step.workflowPolicy?.retry?.maxRetries > 0 && (
              <span className="text-xs text-muted">Thử lại {step.workflowPolicy.retry.maxRetries} lần</span>
            )}
            {step.workflowPolicy?.onFailure === 'STOP' && (
              <span className="text-xs text-down">Dừng khi lỗi</span>
            )}
            {step.workflowPolicy?.onFailure === 'CONTINUE' && (
              <span className="text-xs text-muted">Tiếp tục khi lỗi</span>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted">
        Sơ đồ xem trước chỉ hiển thị cấu hình; điều kiện được kiểm tra khi Runner thực thi với biến thật.
      </p>
    </details>
  );
}

export default function WorkflowStepSettings({ step, method, previousVariables = [], onChange }) {
  const policy = useMemo(
    () => ({
      ...defaultPolicy(),
      ...(step.workflowPolicy || {}),
      retry: { ...defaultPolicy().retry, ...(step.workflowPolicy?.retry || {}) },
    }),
    [step.workflowPolicy],
  );
  const unsafe = !safeMethods.has(method || step.method);
  const patch = (next) => onChange({ ...policy, ...next });
  const patchRetry = (next) => patch({ retry: { ...policy.retry, ...next } });
  const conditions = policy.condition;
  const compare = conditions && !['EXISTS', 'NOT_EXISTS'].includes(conditions.operator);
  return (
    <details className="rounded-lg border border-line bg-surface/60 p-3 text-sm">
      <summary className="flex cursor-pointer select-none items-center gap-2 font-medium text-brand">
        <GitBranch size={15} /> Workflow nâng cao{' '}
        {hasAdvancedWorkflow(policy) ? '· Đã cấu hình' : '· Mặc định'}
      </summary>
      <div className="mt-3 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <GitBranch size={15} /> Điều kiện thực thi
          </div>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={Boolean(conditions)}
              onChange={(e) =>
                patch({
                  condition: e.target.checked
                    ? { variable: previousVariables[0] || '', operator: 'EXISTS', value: '', onFalse: 'SKIP' }
                    : null,
                })
              }
            />
            Chỉ chạy bước khi thỏa điều kiện
          </label>
          {conditions && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={label}>
                Tên biến (Environment hoặc từ bước trước)
                <input
                  className={field}
                  list={`workflow-vars-${step.requestId}`}
                  value={conditions.variable}
                  maxLength={64}
                  placeholder="token"
                  onChange={(e) => patch({ condition: { ...conditions, variable: e.target.value } })}
                />
                <datalist id={`workflow-vars-${step.requestId}`}>
                  {previousVariables.map((name) => (
                    <option value={name} key={name} />
                  ))}
                </datalist>
              </label>
              <label className={label}>
                Toán tử
                <select
                  className={field}
                  value={conditions.operator}
                  onChange={(e) => patch({ condition: { ...conditions, operator: e.target.value } })}
                >
                  <option value="EXISTS">Tồn tại</option>
                  <option value="NOT_EXISTS">Không tồn tại</option>
                  <option value="EQ">Bằng</option>
                  <option value="NEQ">Khác</option>
                  <option value="GT">Lớn hơn (số)</option>
                  <option value="GTE">Lớn hơn hoặc bằng</option>
                  <option value="LT">Nhỏ hơn (số)</option>
                  <option value="LTE">Nhỏ hơn hoặc bằng</option>
                </select>
              </label>
              {compare && (
                <label className={label}>
                  Giá trị so sánh {numericOperators.includes(conditions.operator) ? '(số)' : ''}
                  <input
                    className={field}
                    value={conditions.value || ''}
                    maxLength={120}
                    placeholder="Giá trị không bí mật"
                    onChange={(e) => patch({ condition: { ...conditions, value: e.target.value } })}
                  />
                </label>
              )}
              <label className={label}>
                Nếu điều kiện sai
                <select
                  className={field}
                  value={conditions.onFalse || 'SKIP'}
                  onChange={(e) => patch({ condition: { ...conditions, onFalse: e.target.value } })}
                >
                  <option value="SKIP">Bỏ qua bước, chạy bước kế tiếp</option>
                  <option value="STOP">Đánh dấu lỗi và dừng workflow</option>
                </select>
              </label>
              <p className="sm:col-span-2 text-xs text-warning">
                Token thật vẫn được dùng: lưu nó ở Environments dưới dạng biến bí mật. Ở đây nhập tên biến (ví
                dụ token), Runner sẽ kiểm tra giá trị thật khi chạy. Tránh nhập token trực tiếp vào ô so sánh
                vì cấu hình Workflow được lưu trong database.
              </p>
            </div>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            <span className="inline-flex items-center gap-1">
              <Timer size={14} /> Đợi trước khi chạy (ms, tối đa 10000)
            </span>
            <EditableNumber
              min={0}
              max={10000}
              step={100}
              value={policy.delayMs}
              onChange={(delayMs) => patch({ delayMs })}
            />
          </label>
          <label className={label}>
            <span className="inline-flex items-center gap-1">
              <ShieldAlert size={14} /> Khi bước thất bại
            </span>
            <select
              className={field}
              value={policy.onFailure}
              onChange={(e) => patch({ onFailure: e.target.value })}
            >
              <option value="INHERIT">Theo Collection (mặc định)</option>
              <option value="STOP">Luôn dừng</option>
              <option value="CONTINUE">Tiếp tục bước sau</option>
            </select>
          </label>
        </div>
        <div className="space-y-3 rounded-lg border border-line p-3">
          <div className="flex items-center gap-2 font-medium">
            <RotateCcw size={15} /> Retry Policy
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Số lần thử lại (0–3)
              <EditableNumber
                min={0}
                max={3}
                step={1}
                value={policy.retry.maxRetries}
                onChange={(maxRetries) => patchRetry({ maxRetries })}
              />
            </label>
            <label className={label}>
              Chờ retry ban đầu (ms, tối đa 3000)
              <EditableNumber
                min={0}
                max={3000}
                step={100}
                value={policy.retry.baseDelayMs}
                onChange={(baseDelayMs) => patchRetry({ baseDelayMs })}
              />
            </label>
          </div>
          {policy.retry.maxRetries > 0 && (
            <>
              <p className="text-xs text-muted">
                Chỉ retry khi gặp những loại lỗi được chọn. Delay tăng theo cấp số nhân, tối đa 5 giây.
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {OPTIONS.map(([value, name]) => (
                  <label key={value} className="flex items-center gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={policy.retry.retryOn.includes(value)}
                      onChange={(e) =>
                        patchRetry({
                          retryOn: e.target.checked
                            ? [...policy.retry.retryOn, value]
                            : policy.retry.retryOn.filter((x) => x !== value),
                        })
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
              {unsafe && (
                <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={policy.retry.allowUnsafe}
                    onChange={(e) => patchRetry({ allowUnsafe: e.target.checked })}
                  />
                  Tôi xác nhận cho phép gửi lại {method || step.method}. Request này có thể tạo/sửa/xóa dữ
                  liệu nhiều lần; chỉ bật khi endpoint hỗ trợ xử lý trùng an toàn.
                </label>
              )}
            </>
          )}
        </div>
      </div>
    </details>
  );
}
