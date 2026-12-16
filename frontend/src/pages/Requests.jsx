import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { FolderKanban, RefreshCw, ArrowRight, Layers3 } from "lucide-react";
import PageHeader from "../components/layout/PageHeader";
import Card from "../components/ui/Card";
import { useAuth } from "../contexts/AuthContext";
import { createWorkspaceProjectApi } from "../services/workspaceProjectApi";
import { requestLibraryPath } from "../services/requestApi";


export default function Requests() {
  const navigate = useNavigate();
  const { apiFetch } = useAuth();
  const { workspaceApi, projectApi } = useMemo(() => createWorkspaceProjectApi(apiFetch), [apiFetch]);
  const [workspaces, setWorkspaces] = useState([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [projectData, setProjectData] = useState({ workspaceId: null, items: [] });
  const [loading, setLoading] = useState(true);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    workspaceApi.list()
      .then((data) => {
        if (!active) return;
        setWorkspaces(data);
        setWorkspaceId((previous) => data.some((item) => item.id === previous) ? previous : (data[0]?.id ?? ""));
      })
      .catch((err) => { if (active) { setWorkspaces([]); setWorkspaceId(""); setError(err); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceApi, reload]);

  useEffect(() => {
    let active = true;
    setProjectData({ workspaceId: null, items: [] });
    if (!workspaceId) { setProjectsLoading(false); return () => { active = false; }; }
    setProjectsLoading(true);
    projectApi.list(workspaceId)
      .then((items) => {
        if (!active) return;
        setProjectData({ workspaceId, items });
        
      })
      .catch((err) => { if (active) { setError(err); setProjectData({ workspaceId, items: [] }); } })
      .finally(() => { if (active) setProjectsLoading(false); });
    return () => { active = false; };
  }, [projectApi, workspaceId, reload]);

  const projects = projectData.workspaceId === workspaceId ? projectData.items : [];
  const selectedWorkspaceId = workspaces.some((item) => item.id === workspaceId) ? workspaceId : "";

  return (
    <>
      <PageHeader title="API Requests" description="Truy cập nhanh thư viện API theo Workspace và Project" />
      <div className="space-y-5">
        <div className="relative overflow-hidden rounded-2xl border border-brand/25 bg-gradient-to-r from-[#332044]/90 via-[#231B3A]/90 to-panel p-5 shadow-xl shadow-black/10 sm:p-6">
          <div className="pointer-events-none absolute -right-10 -top-20 size-72 rounded-full bg-fuchsia-600/10 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3"><span className="rounded-xl bg-brand/15 p-3 text-brand"><Layers3 size={24}/></span>
              <div><h2 className="text-xl font-semibold text-ink">Thư viện API</h2><p className="mt-1 text-sm text-muted">Chọn một Project để quản lý và kiểm thử API.</p></div></div>
            <button type="button" onClick={()=>setReload(v=>v+1)} disabled={loading || projectsLoading} className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-brand/10 disabled:opacity-50"><RefreshCw size={16}/> Tải lại</button>
          </div>
        </div>
        {error && <p role="alert" className="rounded-xl border border-down/40 bg-down/10 p-3 text-sm text-down">{error.message || "Không tải được dữ liệu."}</p>}
        {loading ? <Card><p className="text-sm text-muted">Đang tải Workspaces...</p></Card> : workspaces.length === 0 ? (
          <Card><p className="text-sm text-muted">Chưa có Workspace. Hãy tạo Workspace trước.</p><button type="button" className="mt-3 rounded-lg bg-brand px-4 py-2 text-sm text-white" onClick={()=>navigate("/workspaces")}>Đến Workspaces</button></Card>
        ) : <div className="grid gap-4 xl:grid-cols-[minmax(250px,0.8fr)_minmax(0,1.6fr)]">
          <section className="rounded-2xl border border-line bg-panel/70 p-4 sm:p-5" aria-label="Chọn Workspace">
            <h3 className="font-semibold text-ink">Workspaces</h3><p className="mt-1 text-xs text-muted">Chọn nơi lưu trữ API</p>
            <div className="mt-4 space-y-2">
              {workspaces.map((item)=><button key={item.id} type="button" onClick={()=>{setError(null);setWorkspaceId(item.id);}}
                aria-pressed={selectedWorkspaceId===item.id} className={`flex w-full items-center justify-between gap-2 rounded-xl border p-3 text-left text-sm transition hover:border-brand/50 ${selectedWorkspaceId===item.id ? "border-brand/55 bg-brand/15 text-ink" : "border-line bg-surface/70 text-muted"}`}>
                <span className="flex min-w-0 items-center gap-2"><Layers3 size={17} className="shrink-0 text-brand"/><span className="truncate">{item.name}</span></span>{selectedWorkspaceId===item.id && <span className="size-2 shrink-0 rounded-full bg-brand"/>}
              </button>)}
            </div>
          </section>
          <section className="rounded-2xl border border-line bg-panel/70 p-4 sm:p-5" aria-label="Chọn Project">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-ink">Projects</h3><p className="mt-1 text-xs text-muted">Mở thư viện API của một dự án</p></div><span className="text-xs text-muted">{projectsLoading ? "Đang tải..." : `${projects.length} Project`}</span></div>
            {projectsLoading ? <p className="mt-8 text-sm text-muted">Đang tải Projects...</p> : projects.length===0 ? <div className="mt-5 rounded-xl border border-dashed border-line p-8 text-center"><FolderKanban size={24} className="mx-auto mb-2 text-brand"/><p className="text-sm text-muted">Workspace này chưa có Project.</p><button type="button" onClick={()=>navigate(`/workspaces/${encodeURIComponent(selectedWorkspaceId)}/projects`)} className="mt-3 text-sm text-brand hover:text-ink">Quản lý Projects</button></div> :
              <div className="mt-4 grid gap-3 sm:grid-cols-2">{projects.map((item,index)=><button type="button" key={item.id} onClick={()=>navigate(requestLibraryPath(selectedWorkspaceId,item.id))} className={`group flex min-w-0 flex-col rounded-xl border border-line p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-brand/50 ${index%2===0?"bg-gradient-to-br from-[#30203D] to-surface":"bg-gradient-to-br from-[#222846] to-surface"}`}>
                <div className="flex items-center justify-between gap-2"><span className="rounded-xl bg-brand/15 p-2.5 text-brand"><FolderKanban size={19}/></span><ArrowRight size={17} className="text-muted transition group-hover:translate-x-1 group-hover:text-brand"/></div>
                <span className="mt-3 truncate text-sm font-semibold text-ink" title={item.name}>{item.name}</span><span className="mt-1 line-clamp-2 text-xs text-muted">{item.description||"Mở danh sách API đã lưu"}</span>
              </button>)}</div>}
          </section>
        </div>}
      </div>
    </>
  );
}
