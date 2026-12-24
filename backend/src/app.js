// API_MONITOR_V45_SCENARIOS_REGRESSION
// API_MONITOR_V44_CONTRACT_TESTING
// API_MONITOR_V43_AI_WORKSPACE_ASSISTANT
// API_MONITOR_V42_MOCK
// API_MONITOR_V41D_ADVANCED_REPORTS
import express from 'express';
import cookieParser from 'cookie-parser';
import { configureTrustedProxy } from './lib/trustedProxy.js';
import healthRoutes from './routes/health.routes.js';
import databaseRoutes from './routes/database.routes.js';
import authRoutes from './routes/auth.routes.js';
import socialAuthRoutes from './routes/socialAuth.routes.js';
import telegramRoutes from './routes/telegram.routes.js';
import workspaceRoutes from './routes/workspace.routes.js';
import projectRoutes from './routes/project.routes.js';
import requestRoutes from './routes/request.routes.js';
import requestCatalogRoutes from './routes/requestCatalog.routes.js';
import monitorRoutes from './routes/monitor.routes.js';
import incidentRoutes from './routes/incident.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import testingRoutes from './routes/testing.routes.js';
import contractsRoutes from './routes/contracts.routes.js';
import scenariosRoutes from './routes/scenarios.routes.js';
import aiWorkspaceRoutes from './routes/aiWorkspace.routes.js';
import mockServersRoutes from './routes/mockServers.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import environmentRoutes from './routes/environments.routes.js';
import { startTestingWorker } from './jobs/testingRunner.js';
import analyticsRoutes from './routes/analytics.routes.js';
import pushRoutes from './routes/push.routes.js';
import { startPushDeliveryWorker } from './jobs/pushDelivery.js';
import { errorHandler } from './middleware/error.middleware.js';
import { startSessionCleanup } from './jobs/sessionCleanup.js';

const app = express();
app.disable('x-powered-by');
configureTrustedProxy(app);
if (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'true') {
  throw new Error('Production requires secure cookies and HTTPS');
}
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/v1/health', healthRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/auth/social', socialAuthRoutes);
app.use('/api/v1/telegram', telegramRoutes);
app.use('/api/v1/monitors', monitorRoutes);
app.use('/api/v1/incidents', incidentRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/testing', testingRoutes);
app.use('/api/v1/contracts', contractsRoutes);
app.use('/api/v1/scenarios', scenariosRoutes);
app.use('/api/v1/ai-workspace', aiWorkspaceRoutes);
app.use('/api/v1/mock-servers', mockServersRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/environments', environmentRoutes);
app.use('/api/v1/push', pushRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/requests', requestCatalogRoutes);
app.use('/api/v1/workspaces/:workspaceId/projects/:projectId/requests', requestRoutes);
app.use('/api/v1/workspaces/:workspaceId/projects', projectRoutes);
app.use('/api/v1/workspaces', workspaceRoutes);
if (process.env.NODE_ENV === 'development' && process.env.ENABLE_DEBUG_ROUTES === 'true') {
  app.use('/api/v1/database', databaseRoutes);
}
app.use((_req, res) => res.status(404).json({ success: false, error: { code: 'ROUTE_NOT_FOUND', message: 'API endpoint not found' } }));
app.use(errorHandler);
startSessionCleanup();
void startTestingWorker().catch(error => console.error('[TEST WORKER INIT]', error?.code ?? error));
startPushDeliveryWorker();
export default app;
