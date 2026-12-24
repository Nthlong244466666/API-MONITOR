// API_MONITOR_V43_AI_WORKSPACE_ASSISTANT
import { Outlet } from "react-router";
import Sidebar from "./Sidebar";
import WorkspaceAiAssistant from "../ai/WorkspaceAiAssistant";
import MobileNav from "./MobileNav";

export default function AppLayout() {
  return (
    <div className="app-shell flex min-h-dvh text-ink">
      <Sidebar />
      <main className="app-main min-w-0 flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-6">
        <Outlet />
        <WorkspaceAiAssistant />
      </main>
      <MobileNav />
    </div>
  );
}
