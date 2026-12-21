import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Play, Plus, Trash2, X, StopCircle, Save, GitCompareArrows, AlertTriangle } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';
import { useAuth } from '../contexts/AuthContext';
import { createRequestApi } from '../services/requestApi';
import { createTestingApi } from '../services/testingApi';
import RunSummary from '../components/testing/RunSummary';
import ActionDialog from '../components/ui/ActionDialog';
import { downloadReport, csvReport } from '../services/testingReport';

const btn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-40';
const input = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand';
const statuses = { PENDING: 'Chờ chạy', RUNNING: 'Đang chạy', PASSED: 'Thành công', FAILED: 'Thất bại', SKIPPED: 'Bỏ qua', CANCELLED: 'Đã hủy' };
const stamp = d => d ? new Date(d).toLocaleString('vi-VN') : '—';
const INITIAL = { name: '', description: '', stopOnFailure: false, steps: [] };
export default function TestingCenter() {
  const { apiFetch } = useAuth();
  const requestApi = useMemo(() => createRequestApi(apiFetch), [apiFetch]);
  const api = useMemo(() => createTestingApi(apiFetch), [apiFetch]);
  const [collections, setCollections] = useState([]);
  const [collectionTotal, setCollectionTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [runState, setRunState] = useState('ALL');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [currentId, setCurrentId] = useState('');
  const [draft, setDraft] = useState(INITIAL);
  const [savedDraft, setSavedDraft] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [catalog, setCatalog] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogMore, setCatalogMore] = useState(false);
  const [run, setRun] = useState(null);
  const [runs, setRuns] = useState([]);
  const [runPage, setRunPage] = useState(1);
  const [runTotal, setRunTotal] = useState(0);
  const [compareIds, setCompareIds] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const active = ['PENDING','RUNNING'].includes(run?.status);
  const dirty = !isNew && currentId && savedDraft !== JSON.stringify(draft);

  useEffect(() => { let mounted = true;
    api.collections(search, page, runState).then(data => { if(mounted) { setCollections(data.items || []); setCollectionTotal(data.total || 0); } }).catch(e => { if(mounted) setError(e.message); });
    return () => { mounted = false; };
  }, [api, search, page, runState, reload]);
  useEffect(() => { let mounted = true;
    requestApi.catalog({ search: catalogSearch, page: catalogPage, limit: 20, sort: 'nameAsc' }).then(data => { if(mounted) { setCatalog(data.items || []); setCatalogMore(Boolean(data.hasMore)); } }).catch(e => { if(mounted) setError(e.message); });
    return () => { mounted = false; };
  }, [requestApi, catalogSearch, catalogPage]);
  useEffect(() => { let mounted = true;
    if (!currentId) { setRuns([]); setRunTotal(0); return; }
    api.runs(currentId, runPage).then(data => { if(mounted) { setRuns(data.items || []); setRunTotal(data.total || 0); } }).catch(e => { if(mounted) setError(e.message); });
    return () => { mounted = false; };
  }, [api, currentId, runPage, reload]);
  useEffect(() => {
    if (!run?.id || !active) return undefined;
    let mounted = true;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const latest = await api.getRun(run.id);
        if (!mounted) return;
        setRun(old => JSON.stringify(old) === JSON.stringify(latest) ? old : latest);
        if (!['PENDING', 'RUNNING'].includes(latest.status)) setReload(x => x+1);
      } catch(e) { if(mounted) setError(e.message); }
    };
    const timer = setInterval(() => void poll(), 1500);
    return () => { mounted = false; clearInterval(timer); };
  }, [api, run?.id, active]);

  async function perform(fn, success) { if(busy) return; setBusy(true); setError(''); setInfo(''); try { const value = await fn(); if(success) setInfo(success); return value; } catch(e) { setError(e?.message || 'Thao tác thất bại.'); return null; } finally { setBusy(false); } }
  async function selectCollection(id) {
    if(busy) return;
    const data = await perform(() => api.getCollection(id));
    if (!data) return;
    const loadedDraft = { name:data.name, description:data.description || '', stopOnFailure:data.stopOnFailure, steps:data.steps.map(s => ({ requestId:s.requestId, name:s.name, method:s.method })) };
    setCurrentId(id); setDraft(loadedDraft); setSavedDraft(JSON.stringify(loadedDraft));
    setIsNew(false); setRun(null); setRunPage(1); setCompareIds([]); setComparison(null);
  }
  function newCollection() { setIsNew(true); setCurrentId(''); setDraft(INITIAL); setSavedDraft(null); setRun(null); setRuns([]); setCompareIds([]); setComparison(null); }
  function move(i, delta) { setDraft(p => { const arr=[...p.steps], to=i+delta; if(to<0||to>=arr.length) return p; [arr[i],arr[to]]=[arr[to],arr[i]]; return {...p, steps:arr}; }); }
  const isSelected = id => draft.steps.some(s=>s.requestId===id);
  const known = new Map([...catalog, ...draft.steps].filter(x => x.id || x.requestId).map(x => [x.id || x.requestId, x]));
  function addRequest(item) { setDraft(p => p.steps.length >= 30 || p.steps.some(s=>s.requestId===item.id) ? p : {...p, steps:[...p.steps, {requestId:item.id, name:item.name, method:item.method}]}); }
  async function save() {
    const payload = { ...draft, steps: draft.steps.map(s=>({ requestId:s.requestId })) };
    const result = await perform(() => isNew ? api.createCollection(payload) : api.updateCollection(currentId, payload), 'Đã lưu Collection.');
    if(result) { const nextDraft = { name:result.name, description:result.description, stopOnFailure:result.stopOnFailure, steps: result.steps.map(x => ({requestId:x.requestId, name:known.get(x.requestId)?.name || x.requestId, method:known.get(x.requestId)?.method || ''})) }; setCurrentId(result.id); setIsNew(false); setDraft(nextDraft); setSavedDraft(JSON.stringify(nextDraft)); setReload(x=>x+1); }
  }
  async function destroy() {
    if (!currentId || busy) return;
    const done = await perform(() => api.deleteCollection(currentId));
    if(done) { setDeleteOpen(false); newCollection(); setIsNew(false); setReload(x=>x+1); }
  }
  async function start() {
    if(!currentId) return;
    if(dirty) { setError('Bạn cần lưu thay đổi Collection trước khi chạy.'); return; }
    const created = await perform(() => api.run(currentId));
    if(created) { setRun(created); setReload(x=>x+1); }
  }
  async function viewRun(id) { const item = await perform(() => api.getRun(id)); if(item) setRun(item); }
  async function cancel() { if(!run?.id) return; const item = await perform(() => api.cancel(run.id), 'Đã yêu cầu hủy sau bước đang thực thi.'); if(item) setRun(item); }
  async function exportReport(type) {
    if(!run?.id) return;
    const report = await perform(() => api.report(run.id));
    if(!report) return;
    downloadReport(type==='json'?JSON.stringify(report,null,2):csvReport(report), `api-monitor-run-${run.id}.${type}`, type==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8');
  }
  async function compare() { if(compareIds.length !== 2) return; const result = await perform(() => api.compare(compareIds[0],compareIds[1])); if(result) setComparison(result); }

  return <>
    <PageHeader title="Testing Center" description="Quản lý bộ kiểm thử, chạy hàng loạt và xem lịch sử từng bước" />
    <div className="space-y-5">
      {error && <div role="alert" className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm text-down">{error}</div>}
      {info && <div role="status" className="rounded-lg border border-up/30 bg-up/10 p-3 text-sm text-up">{info}</div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
        <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between"><h2 className="font-semibold text-ink">Collections ({collectionTotal})</h2><button className={btn} type="button" onClick={newCollection}><Plus size={16}/> Tạo mới</button></div>
          <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setSearch(searchDraft.trim());setPage(1);}}><input aria-label="Tìm Collection" className={input} value={searchDraft} onChange={e=>setSearchDraft(e.target.value)} placeholder="Tìm Collection..."/><button className={btn} type="submit">Tìm</button></form>
          <label className="block text-xs text-muted">Lọc theo lịch sử chạy<select value={runState} onChange={e=>{setRunState(e.target.value);setPage(1);}} className={`${input} mt-1`}><option value="ALL">Tất cả</option><option value="HAS_RUNS">Đã từng chạy</option><option value="NEVER_RUN">Chưa chạy</option></select></label>
          {collections.length === 0 ? <p className="text-sm text-muted">Chưa có Collection phù hợp.</p> : collections.map(c=><button type="button" key={c.id} onClick={()=>void selectCollection(c.id)} className={`w-full rounded-lg border p-3 text-left text-sm ${currentId===c.id?'border-brand bg-brand/10 text-brand':'border-line text-ink hover:bg-panel-hover'}`}><span className="block font-semibold">{c.name}</span><span className="mt-1 block text-xs text-muted">{c.steps.length} API · {c._count?.runs ?? 0} lần chạy</span></button>)}
          <div className="flex items-center justify-between text-xs text-muted"><span>Trang {page}</span><div className="flex gap-2"><button type="button" className={btn} disabled={page===1} onClick={()=>setPage(n=>n-1)}>Trước</button><button type="button" className={btn} disabled={page*20>=collectionTotal} onClick={()=>setPage(n=>n+1)}>Tiếp</button></div></div>
        </section>
        <div className="space-y-4">
          {(currentId || isNew) ? <section className="space-y-3 rounded-xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-ink">{isNew?'Collection mới':'Chỉnh sửa Collection'}</h2><div className="flex gap-2"><button type="button" className={btn} disabled={busy || draft.steps.length===0} onClick={()=>void save()}><Save size={16}/> Lưu</button>{!isNew && <button type="button" className={btn} disabled={busy || active} onClick={()=>setDeleteOpen(true)}><Trash2 size={16}/> Xóa</button>}</div></div>
            <label className="block text-sm text-muted">Tên Collection<input className={`${input} mt-1`} maxLength={120} value={draft.name} onChange={e=>setDraft(p=>({...p,name:e.target.value}))} placeholder="Ví dụ: Smoke Test API"/></label>
            <label className="block text-sm text-muted">Mô tả<textarea className={`${input} mt-1`} maxLength={500} rows={2} value={draft.description} onChange={e=>setDraft(p=>({...p,description:e.target.value}))}/></label>
            <label className="flex gap-2 text-sm text-ink"><input type="checkbox" checked={draft.stopOnFailure} onChange={e=>setDraft(p=>({...p,stopOnFailure:e.target.checked}))}/> Dừng sau bước thất bại</label>
            <h3 className="text-sm font-semibold text-ink">Thứ tự kiểm thử ({draft.steps.length}/30)</h3>
            {draft.steps.length===0 && <p className="text-sm text-muted">Chọn các API ở thư viện bên dưới.</p>}
            {draft.steps.map((s,i)=><div key={s.requestId} className="flex items-center gap-2 rounded-lg border border-line p-2 text-sm"><span className="text-muted">{i+1}.</span><span className="min-w-0 flex-1 truncate text-ink">{s.name || known.get(s.requestId)?.name || `Request ${i+1}`}</span><button className={btn} type="button" aria-label="Chuyển lên" disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp size={14}/></button><button className={btn} type="button" aria-label="Chuyển xuống" disabled={i===draft.steps.length-1} onClick={()=>move(i,1)}><ArrowDown size={14}/></button><button className={btn} type="button" aria-label="Bỏ bước" onClick={()=>setDraft(p=>({...p,steps:p.steps.filter(x=>x.requestId!==s.requestId)}))}><X size={14}/></button></div>)}
            <div className="rounded-lg border border-line bg-surface p-3"><h3 className="mb-2 text-sm font-semibold text-ink">Thêm API từ thư viện</h3><input className={input} value={catalogSearch} onChange={e=>{setCatalogSearch(e.target.value);setCatalogPage(1);}} placeholder="Tìm tên API..."/>
              <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">{catalog.map(item=><div key={item.id} className="flex items-center justify-between gap-2 rounded-lg p-2 hover:bg-panel-hover"><div className="min-w-0"><p className="truncate text-sm text-ink">{item.name}</p><p className="text-xs text-muted">{item.method} · {item.project?.name}</p></div><button type="button" className={btn} disabled={isSelected(item.id)||draft.steps.length>=30} onClick={()=>addRequest(item)}>{isSelected(item.id)?'Đã thêm':'Thêm'}</button></div>)}</div>
              <div className="mt-2 flex items-center justify-between text-xs text-muted"><span>Trang {catalogPage}</span><div className="flex gap-2"><button type="button" className={btn} disabled={catalogPage===1} onClick={()=>setCatalogPage(n=>n-1)}>Trước</button><button type="button" className={btn} disabled={!catalogMore} onClick={()=>setCatalogPage(n=>n+1)}>Tiếp</button></div></div>
            </div>
            {!isNew && draft.steps.some(s => ['POST','PUT','PATCH','DELETE'].includes(s.method)) && <div role="note" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-ink"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden="true"/><p><span className="font-semibold">Lưu ý:</span> Collection có request POST, PUT, PATCH hoặc DELETE có thể thay đổi dữ liệu trên API đích. Hãy kiểm tra trước khi chạy.</p></div>}
            {!isNew && <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3"><button type="button" className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" disabled={busy||active||dirty} onClick={()=>void start()}><Play size={16}/> Chạy Collection / Chạy lại</button><p className="text-xs text-muted">{dirty ? 'Có thay đổi chưa lưu. Lưu trước khi chạy.' : 'Lần chạy mới sử dụng cấu hình đã lưu.'}</p></div>}
          </section> : <section className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">Chọn Collection bên trái hoặc tạo mới.</section>}
          {run && <div className="space-y-3"><div className="flex flex-wrap gap-2">{active && <button className={btn} type="button" disabled={busy||run.cancelRequested} onClick={()=>void cancel()}><StopCircle size={16}/> {run.cancelRequested?'Đang hủy...':'Hủy lượt chạy'}</button>}<button className={btn} type="button" disabled={busy||active} onClick={()=>void exportReport('json')}><Download size={16}/> JSON</button><button className={btn} type="button" disabled={busy||active} onClick={()=>void exportReport('csv')}><Download size={16}/> CSV</button></div><RunSummary run={run}/></div>}
          {currentId && !isNew && <section className="space-y-3 rounded-xl border border-line bg-panel p-4"><h3 className="font-semibold text-ink">Lịch sử chạy ({runTotal})</h3>{runs.length===0 ? <p className="text-sm text-muted">Chưa có lần chạy.</p> : runs.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm"><div><p className="text-ink">{stamp(r.createdAt)}</p><p className="text-xs text-muted">{statuses[r.status]} · PASS {r.summary.passed} / FAIL {r.summary.failed}</p></div><div className="flex items-center gap-2"><label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" checked={compareIds.includes(r.id)} onChange={e=>setCompareIds(p=>e.target.checked?[...p.slice(-1),r.id]:p.filter(x=>x!==r.id))}/> So sánh</label><button className={btn} type="button" onClick={()=>void viewRun(r.id)}>Chi tiết</button></div></div>)}
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted">Trang {runPage}</p><div className="flex gap-2"><button type="button" className={btn} disabled={runPage===1} onClick={()=>setRunPage(x=>x-1)}>Trước</button><button type="button" className={btn} disabled={runPage*20>=runTotal} onClick={()=>setRunPage(x=>x+1)}>Tiếp</button></div><button type="button" className={btn} disabled={compareIds.length!==2||busy} onClick={()=>void compare()}><GitCompareArrows size={16}/> So sánh 2 lượt</button></div>
            {comparison && <div className="rounded-lg border border-line bg-surface p-3 text-sm text-ink"><p className="font-semibold">Chênh lệch (lượt 2 so với lượt 1)</p><p>PASS: {comparison.delta.passed >=0?'+':''}{comparison.delta.passed} · FAIL: {comparison.delta.failed>=0?'+':''}{comparison.delta.failed} · Tổng độ trễ: {comparison.delta.totalLatencyMs>=0?'+':''}{comparison.delta.totalLatencyMs} ms</p><div className="mt-3 space-y-1">{comparison.steps?.map(s=><p key={s.position} className="text-xs text-muted">{s.position+1}. {s.name}: {statuses[s.before]||s.before} → {statuses[s.after]||s.after} · {s.beforeMs??'—'} → {s.afterMs??'—'} ms</p>)}</div></div>}
          </section>}
        </div>
      </div>
    </div>
    <ActionDialog open={deleteOpen} title="Xóa Collection?" description="Collection và toàn bộ lịch sử chạy sẽ bị xóa vĩnh viễn. Thao tác không thể hoàn tác." danger confirmLabel="Xóa Collection" busy={busy} onClose={()=>setDeleteOpen(false)} onConfirm={()=>void destroy()}/>
  </>;
}
