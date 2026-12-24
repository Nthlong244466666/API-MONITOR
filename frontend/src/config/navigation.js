// API_MONITOR_V44_CONTRACT_TESTING
// API_MONITOR_V42_MOCK
// API_MONITOR_V41D_ADVANCED_REPORTS

import {
  LayoutDashboard,
  Layers3,
  Code2,
  FlaskConical,
  FileCode2,
  SlidersHorizontal,
  Activity,
  TriangleAlert,
  BarChart3,
  ServerCog,
} from "lucide-react";

export const menuItems = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard },
  { path: "/workspaces", label: "Workspaces", icon: Layers3 },
  { path: "/requests", label: "API Requests", icon: Code2 },
  { path: "/testing", label: "Testing Center", icon: FlaskConical },
  { path: "/contracts", label: "Contracts", icon: FileCode2 },
  { path: "/reports", label: "Reports", icon: BarChart3 },
  { path: "/mock-servers", label: "Mock Servers", icon: ServerCog },
  { path: "/environments", label: "Environments", icon: SlidersHorizontal },
  { path: "/monitors", label: "Monitors", icon: Activity },
  { path: "/incidents", label: "Incidents", icon: TriangleAlert },
];
  