import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
// API Monitor v4.1-B Cross Navigation & Validation Fix
import { Plus, Save, Trash2, Shield, Layers3, Pencil, AlertTriangle } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createEnvironmentApi } from '../services/environmentApi';
import ActionDialog from '../components/ui/ActionDialog';
import { getPageCache, putPageCache, dropPageCache } from '../lib/pageCache';

const btn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink hover:bg-panel-hover disabled:opacity-40';
const primary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-40';
const input =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand';
const blankVariable = { name: '', value: '', isSecret: false };
export default function Environments() {
  const [params] = useSearchParams();
  const targetEnvironmentId = params.get('environmentId');
  const { apiFetch, user } = useAuth();
  const cacheUser = user?.id ?? user?.email;
  const initialCache = useMemo(() => getPageCache(cacheUser, 'environments:list'), [cacheUser]);
  const api = useMemo(() => createEnvironmentApi(apiFetch), [apiFetch]);
  const [items, setItems] = useState(() => initialCache?.items ?? []);
  const [selected, setSelected] = useState(() => initialCache?.items?.[0]?.id ?? '');
  const [variables, setVariables] = useState(
    () => getPageCache(cacheUser, `environments:variables:${initialCache?.items?.[0]?.id ?? ''}`) ?? [],
  );
  const [variablesFor, setVariablesFor] = useState(() => initialCache?.items?.[0]?.id ?? '');
  const [variablesLoaded, setVariablesLoaded] = useState(() =>
    Boolean(getPageCache(cacheUser, `environments:variables:${initialCache?.items?.[0]?.id ?? ''}`)),
  );
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [variable, setVariable] = useState(blankVariable);
  const [editingVariable, setEditingVariable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [encryptionReady, setEncryptionReady] = useState(() => initialCache?.encryptionReady ?? null);
  const [confirm, setConfirm] = useState(null);
  const current = items.find((x) => x.id === selected);
  useEffect(() => {
    const handler = (e) => {
      if (e.detail?.mode !== 'environments' || !selected) return;
      void api
        .variables(selected)
        .then((data) => {
          setVariables(data);
          setItems((old) =>
            old.map((item) =>
              item.id === selected ? { ...item, _count: { ...item._count, variables: data.length } } : item,
            ),
          );
        })
        .catch((err) => setError(err?.message || 'Không cập nhật được danh sách biến.'));
    };
    window.addEventListener('api-monitor:ai-updated', handler);
    return () => window.removeEventListener('api-monitor:ai-updated', handler);
  }, [api, selected]);
  const load = async () => {
    const data = await api.list();
    setItems(data.items ?? []);
    setEncryptionReady(Boolean(data.encryptionReady));
    putPageCache(cacheUser, 'environments:list', {
      items: data.items ?? [],
      encryptionReady: Boolean(data.encryptionReady),
    });
    setSelected((old) =>
      targetEnvironmentId && data.items?.some((x) => x.id === targetEnvironmentId)
        ? targetEnvironmentId
        : old && data.items?.some((x) => x.id === old)
          ? old
          : (data.items?.[0]?.id ?? ''),
    );
  };
  useEffect(() => {
    let live = true;
    api
      .list()
      .then((data) => {
        if (!live) return;
        setItems(data.items ?? []);
        setEncryptionReady(Boolean(data.encryptionReady));
        putPageCache(cacheUser, 'environments:list', {
          items: data.items ?? [],
          encryptionReady: Boolean(data.encryptionReady),
        });
        setSelected((old) =>
          targetEnvironmentId && data.items?.some((x) => x.id === targetEnvironmentId)
            ? targetEnvironmentId
            : old && data.items?.some((x) => x.id === old)
              ? old
              : (data.items?.[0]?.id ?? ''),
        );
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api, cacheUser, targetEnvironmentId]);
  useEffect(() => {
    let live = true;
    const cached = selected ? getPageCache(cacheUser, `environments:variables:${selected}`) : null;
    setVariables(cached ?? []);
    setVariablesFor(selected);
    setVariablesLoaded(Boolean(cached) || !selected);
    if (selected)
      api
        .variables(selected)
        .then((data) => {
          if (!live) return;
          setVariables(data);
          setVariablesLoaded(true);
          putPageCache(cacheUser, `environments:variables:${selected}`, data);
        })
        .catch((e) => {
          if (live) {
            setVariablesLoaded(true);
            setError(e.message);
          }
        });
    return () => {
      live = false;
    };
  }, [api, selected, cacheUser]);
  useEffect(() => {
    if (current && !creating) {
      setName(current.name);
      setDescription(current.description ?? '');
    }
  }, [current?.id, current?.name, current?.description, creating]);
  async function action(fn) {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e.message || 'Không thực hiện được thao tác.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  function newEnvironment() {
    setCreating(true);
    setName('');
    setDescription('');
    setEditingVariable(false);
    setError('');
  }
  async function saveEnvironment(e) {
    e.preventDefault();
    if (name.trim().length < 2) return;
    const ok = await action(async () => {
      const result = creating
        ? await api.create({ name: name.trim(), description: description.trim() })
        : await api.update(selected, { name: name.trim(), description: description.trim() });
      await load();
      if (creating) setSelected(result.id);
      setCreating(false);
    });
    if (ok) setEditingVariable(false);
  }
  async function saveVariable(e) {
    e.preventDefault();
    if (!selected || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(variable.name)) return;
    if (variable.existingName && variable.isSecret && !variable.value) {
      setError('Để cập nhật biến bí mật, bạn cần nhập giá trị mới.');
      return;
    }
    const ok = await action(async () => {
      const environmentId = selected;
      await api.saveVariable(environmentId, {
        name: variable.name,
        value: variable.value,
        isSecret: variable.isSecret,
      });
      const latest = await api.variables(environmentId);
      setVariables(latest);
      putPageCache(cacheUser, `environments:variables:${environmentId}`, latest);
      dropPageCache(cacheUser, 'environments:list');
      setItems((old) =>
        old.map((item) =>
          item.id === environmentId
            ? { ...item, _count: { ...item._count, variables: latest.length } }
            : item,
        ),
      );
    });
    if (ok) {
      setEditingVariable(false);
      setVariable(blankVariable);
    }
  }
  function confirmDeleteEnvironment() {
    setConfirm({
      title: 'Xóa Environment?',
      description: `Môi trường “${current.name}” và toàn bộ biến sẽ bị xóa vĩnh viễn.`,
      run: async () => {
        await api.remove(current.id);
        dropPageCache(cacheUser, `environments:variables:${current.id}`);
        await load();
        setVariables([]);
      },
    });
  }
  function confirmDeleteVariable(item) {
    setConfirm({
      title: 'Xóa biến?',
      description: `Biến “${item.name}” sẽ bị xóa khỏi môi trường này.`,
      run: async () => {
        const environmentId = selected;
        await api.deleteVariable(environmentId, item.name);
        const latest = await api.variables(environmentId);
        setVariables(latest);
        putPageCache(cacheUser, `environments:variables:${environmentId}`, latest);
        dropPageCache(cacheUser, 'environments:list');
        setItems((old) =>
          old.map((env) =>
            env.id === environmentId ? { ...env, _count: { ...env._count, variables: latest.length } } : env,
          ),
        );
      },
    });
  }
  const editVar = (v) => {
    setVariable({ name: v.name, value: v.value ?? '', isSecret: v.isSecret, existingName: v.name });
    setEditingVariable(true);
  };
  return (
    <>
      <PageHeader title="Environments" />
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">Tạo và quản lý các bộ biến dùng khi kiểm thử API.</p>
          <Link
            className="inline-flex items-center rounded-lg border border-line bg-surface px-3 py-2 text-sm text-brand hover:bg-panel-hover"
            to={selected ? '/testing?environmentId=' + encodeURIComponent(selected) : '/testing'}
          >
            {params.get('returnTo') === 'testing'
              ? 'Quay lại Testing Center'
              : 'Sử dụng trong Testing Center'}
          </Link>
        </div>
        {encryptionReady === false && (
          <div
            className="flex gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
            role="status"
          >
            <AlertTriangle size={18} className="shrink-0" />
            Chưa thể lưu biến lúc này. Vui lòng kiểm tra cấu hình hệ thống.
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">
            {error}
          </p>
        )}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(245px,0.8fr)_minmax(0,1.5fr)]">
          <section className="rounded-xl border border-line bg-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-ink">Môi trường ({items.length}/20)</h2>
              <button
                type="button"
                disabled={busy || items.length >= 20}
                className={btn}
                onClick={newEnvironment}
              >
                <Plus size={15} /> Thêm
              </button>
            </div>
            {items.length === 0 && <p className="text-sm text-muted">Chưa có môi trường nào. Hãy tạo mới.</p>}
            {items.map((e) => (
              <button
                type="button"
                key={e.id}
                disabled={busy}
                onClick={() => {
                  setSelected(e.id);
                  setCreating(false);
                  setEditingVariable(false);
                  setError('');
                }}
                className={`w-full rounded-lg border p-3 text-left transition ${selected === e.id && !creating ? 'border-brand bg-brand/10' : 'border-line hover:bg-panel-hover'}`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Layers3 size={16} />
                  {e.name}
                </span>
                <span className="mt-1 block text-xs text-muted">
                  {e._count?.variables ?? 0} biến · {e.description || 'Không có mô tả'}
                </span>
              </button>
            ))}
          </section>
          <div className="space-y-5">
            {creating || current ? (
              <section className="rounded-xl border border-line bg-panel p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold text-ink">
                    {creating ? 'Tạo Environment' : 'Cấu hình Environment'}
                  </h2>
                  {!creating && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 rounded-lg border border-down/35 bg-down/5 px-3 py-2 text-sm font-medium text-down transition hover:bg-down/10 disabled:opacity-40"
                      disabled={busy}
                      onClick={confirmDeleteEnvironment}
                      aria-label="Xóa môi trường"
                    >
                      <Trash2 size={15} /> Xóa
                    </button>
                  )}
                </div>
                <form onSubmit={saveEnvironment} className="space-y-3">
                  <label className="block text-sm text-muted">
                    Tên môi trường
                    <input
                      className={`${input} mt-1`}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      minLength={2}
                      maxLength={80}
                      required
                      disabled={busy}
                      placeholder="Development"
                    />
                  </label>
                  <label className="block text-sm text-muted">
                    Mô tả
                    <input
                      className={`${input} mt-1`}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={300}
                      disabled={busy}
                      placeholder="Máy chủ thử nghiệm"
                    />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy || name.trim().length < 2} className={primary}>
                      <Save size={15} /> Lưu
                    </button>
                    {creating && (
                      <button type="button" className={btn} onClick={() => setCreating(false)}>
                        Hủy
                      </button>
                    )}
                  </div>
                </form>
              </section>
            ) : (
              <section className="rounded-xl border border-line bg-panel p-6 text-sm text-muted">
                Chọn hoặc tạo Environment để bắt đầu.
              </section>
            )}
            {current && !creating && (
              <section className="rounded-xl border border-line bg-panel p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-semibold text-ink">Biến môi trường ({variables.length}/50)</h2>
                  </div>
                  <button
                    type="button"
                    className={btn}
                    disabled={busy || !encryptionReady || variables.length >= 50}
                    onClick={() => {
                      setEditingVariable(true);
                      setVariable(blankVariable);
                    }}
                  >
                    <Plus size={15} /> Thêm biến
                  </button>
                </div>
                {editingVariable && (
                  <form
                    className="space-y-3 rounded-lg border border-line bg-surface p-3"
                    onSubmit={saveVariable}
                  >
                    <label className="block text-sm text-muted">
                      Tên biến
                      <input
                        className={`${input} mt-1 font-mono`}
                        required
                        maxLength={64}
                        pattern="[A-Za-z_][A-Za-z0-9_]*"
                        value={variable.name}
                        disabled={busy || Boolean(variable.existingName)}
                        onChange={(e) => setVariable((p) => ({ ...p, name: e.target.value }))}
                        placeholder="baseUrl"
                      />
                    </label>
                    <label className="block text-sm text-muted">
                      Giá trị {variable.isSecret ? '(không hiện giá trị cũ)' : ''}
                      <input
                        className={`${input} mt-1`}
                        type={variable.isSecret ? 'password' : 'text'}
                        autoComplete="off"
                        value={variable.value}
                        onChange={(e) => setVariable((p) => ({ ...p, value: e.target.value }))}
                        maxLength={4096}
                        disabled={busy}
                        placeholder="https://api.example.com"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-muted">
                      <input
                        type="checkbox"
                        checked={variable.isSecret}
                        disabled={busy}
                        onChange={(e) =>
                          setVariable((p) => ({ ...p, isSecret: e.target.checked, value: '' }))
                        }
                      />{' '}
                      Biến bí mật (không trả giá trị về giao diện)
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={
                          busy || !encryptionReady || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(variable.name)
                        }
                        className={primary}
                      >
                        <Save size={15} /> Lưu biến
                      </button>
                      <button type="button" className={btn} onClick={() => setEditingVariable(false)}>
                        Hủy
                      </button>
                    </div>
                  </form>
                )}
                {!variablesLoaded || variablesFor !== selected ? (
                  <p className="text-sm text-muted">Đang tải biến...</p>
                ) : variables.length === 0 ? (
                  <p className="text-sm text-muted">Chưa có biến nào.</p>
                ) : (
                  <div className="space-y-2">
                    {variables.map((v) => (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 font-mono text-sm text-ink">
                            {v.name}
                            {v.isSecret ? <Shield size={14} className="text-warning" /> : null}
                          </p>
                          <p className="mt-1 break-all text-xs text-muted">
                            {v.isSecret ? '•••••••• (đã ẩn)' : v.value || '(rỗng)'}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className={btn}
                            disabled={busy}
                            onClick={() => editVar(v)}
                            aria-label={`Sửa ${v.name}`}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className={btn}
                            disabled={busy}
                            onClick={() => confirmDeleteVariable(v)}
                            aria-label={`Xóa ${v.name}`}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
      <ActionDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ''}
        description={confirm?.description ?? ''}
        danger
        busy={busy}
        confirmLabel="Xác nhận xóa"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const target = confirm;
          if (!target) return;
          const ok = await action(target.run);
          if (ok) setConfirm(null);
        }}
      />
    </>
  );
}
