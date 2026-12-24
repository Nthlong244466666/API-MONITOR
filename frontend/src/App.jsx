// API_MONITOR_V45_SCENARIOS_REGRESSION
// API_MONITOR_V44_CONTRACT_TESTING
// API_MONITOR_V42_MOCK
// API_MONITOR_V41D_ADVANCED_REPORTS

import { Routes, Route, Navigate } from "react-router";
import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import AppLayout from "./components/layout/AppLayout";
import Dashboard from "./pages/Dashboard";
import Workspaces from "./pages/Workspaces";
import WorkspaceProjects from "./pages/WorkspaceProjects";
import ProjectDetail from "./pages/ProjectDetail";
import Requests from "./pages/Requests";
import TestingCenter from "./pages/TestingCenter";
import Contracts from "./pages/Contracts";
import Scenarios from "./pages/Scenarios";
import MockServers from "./pages/MockServers";
import Reports from "./pages/Reports";
import Environments from "./pages/Environments";
import ProjectRequests from "./pages/ProjectRequests";
import RequestStudio from "./pages/RequestStudio";
import Monitors from "./pages/Monitors";
import MonitorDetail from "./pages/MonitorDetail";
import Incidents from "./pages/Incidents";
import IncidentDetail from "./pages/IncidentDetail";
import Notifications from "./pages/Notifications";
import Login from "./pages/Login";
import AuthComplete from "./pages/AuthComplete";
import AccountSettings from "./pages/AccountSettings";
import Register from "./pages/Register";
export default function App() {
  return (
    <AuthProvider>
      
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/auth/complete" element={<AuthComplete />} />
        <Route path="/register" element={<Register />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="workspaces" element={<Workspaces />} />
            <Route path="workspaces/:workspaceId/projects" element={<WorkspaceProjects />} />
            <Route path="workspaces/:workspaceId/projects/:projectId" element={<ProjectDetail />} />
            <Route path="workspaces/:workspaceId/projects/:projectId/requests" element={<ProjectRequests />} />
            <Route path="workspaces/:workspaceId/projects/:projectId/requests/:requestId" element={<RequestStudio />} />
            <Route path="requests" element={<Requests />} />
            <Route path="testing" element={<TestingCenter />} />
            <Route path="contracts" element={<Contracts />} />
            <Route path="testing/scenarios" element={<Scenarios />} />
            <Route path="mock-servers" element={<MockServers />} />
            <Route path="reports" element={<Reports />} />
            <Route path="environments" element={<Environments />} />
            <Route path="monitors" element={<Monitors />} />
            <Route path="monitors/:monitorId" element={<MonitorDetail />} />
            <Route path="incidents" element={<Incidents />} />
            <Route path="incidents/:incidentId" element={<IncidentDetail />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="account" element={<AccountSettings />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      
    </AuthProvider>
  );
}
