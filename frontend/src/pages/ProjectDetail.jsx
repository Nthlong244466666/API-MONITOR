import { Link, useParams } from 'react-router';
import { ArrowLeft, FolderKanban, List, ArrowRight } from 'lucide-react';
import PageHeader from '../components/layout/PageHeader';

export default function ProjectDetail() {
  const { workspaceId, projectId } = useParams();
  const base = `/workspaces/${encodeURIComponent(workspaceId)}/projects`;

  return (
    <>
      <PageHeader title="Project Detail" description="Truy cập tài nguyên của Project" />
      <div className="space-y-5">
        <Link to={base} className="inline-flex items-center gap-2 text-sm text-muted hover:text-brand">
          <ArrowLeft size={16} /> Về danh sách Projects
        </Link>
        <section className="relative overflow-hidden rounded-2xl border border-brand/25 bg-gradient-to-r from-[#342044] via-[#231B3A] to-panel p-6 shadow-xl shadow-black/10">
          <div className="pointer-events-none absolute -right-16 -top-28 size-72 rounded-full bg-fuchsia-500/10 blur-3xl" />
          <div className="relative flex items-center gap-4">
            <span className="rounded-2xl bg-brand/15 p-4 text-brand">
              <FolderKanban size={30} />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-ink">Không gian dự án</h2>
              <p className="mt-1 text-sm text-muted">Quản lý các API Request thuộc Project này.</p>
            </div>
          </div>
        </section>
        <Link
          to={`${base}/${encodeURIComponent(projectId)}/requests`}
          className="group flex items-center justify-between gap-4 rounded-2xl border border-brand/25 bg-gradient-to-br from-[#2B2042] to-surface p-5 transition hover:border-brand/65 sm:p-6"
        >
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-brand/15 p-3 text-brand">
              <List size={23} />
            </span>
            <div>
              <h3 className="font-semibold text-ink">API Requests</h3>
              <p className="mt-1 text-sm text-muted">
                Xem, tạo và chỉnh sửa Request; mở Request Studio để kiểm thử.
              </p>
            </div>
          </div>
          <ArrowRight size={20} className="shrink-0 text-brand transition group-hover:translate-x-1" />
        </Link>
      </div>
    </>
  );
}
