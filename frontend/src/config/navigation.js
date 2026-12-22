
import {
  LayoutDashboard,
  Layers3,
  Code2,
  FlaskConical,
  SlidersHorizontal,
  Activity,
  TriangleAlert,
} from "lucide-react";

export const menuItems = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard },
  { path: "/workspaces", label: "Workspaces", icon: Layers3 },
  { path: "/requests", label: "API Requests", icon: Code2 },
  { path: "/testing", label: "Testing Center", icon: FlaskConical },
  { path: "/environments", label: "Environments", icon: SlidersHorizontal },
  { path: "/monitors", label: "Monitors", icon: Activity },
  { path: "/incidents", label: "Incidents", icon: TriangleAlert },
];
  