// DEBT-04/05: all background workers start only after exclusive HTTP port ownership.
// Health/API respond 503 until DB recovery and worker startup have succeeded.
import { createServer } from 'node:http';
import app from './app.js';
import { startTelegramWorker, stopTelegramWorker } from './jobs/telegramWorker.js';
import { startTestingWorker, stopTestingWorker } from './jobs/testingRunner.js';
import { startMonitorScheduler, stopMonitorScheduler } from './jobs/monitorScheduler.js';
import { startSessionCleanup, stopSessionCleanup } from './jobs/sessionCleanup.js';
import { startPushDeliveryWorker, stopPushDeliveryWorker } from './jobs/pushDelivery.js';
import { prisma } from './lib/prisma.js';

const PORT = Number(process.env.PORT) || 3000;
let ready = false;
let shuttingDown = false;
let shutdownTask = null;
// The socket is never exposed before the database preflight succeeds.
// During worker recovery, requests receive 503 rather than a misleading 200.
const server = createServer((req, res) => {
  if (!ready) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      JSON.stringify({
        success: false,
        error: { code: 'SERVICE_STARTING', message: 'Service is not ready' },
      }),
    );
    return;
  }
  app(req, res);
});

async function shutdown(signal) {
  if (shutdownTask) return shutdownTask;
  shuttingDown = true;
  ready = false;
  shutdownTask = (async () => {
    console.log('Received ' + signal + '. Shutting down...');
    // Stop incoming HTTP first. Worker draining and DB disconnect follow.
    const httpClosed = server.listening
      ? new Promise((resolve) => {
          server.close((error) => {
            if (error) {
              console.error('[SHUTDOWN HTTP]', error?.code ?? 'ERROR');
              process.exitCode = 1;
            }
            resolve();
          });
        })
      : Promise.resolve();
    const workers = [
      ['monitor', () => stopMonitorScheduler()],
      ['testing', () => stopTestingWorker()],
      ['telegram', () => stopTelegramWorker()],
      ['push', () => stopPushDeliveryWorker()],
      ['cleanup', () => stopSessionCleanup()],
    ];
    const results = await Promise.allSettled(
      workers.map(async ([name, stop]) => {
        try {
          await stop();
        } catch (error) {
          console.error('[SHUTDOWN ' + name + ']', error?.code ?? 'ERROR');
          throw error;
        }
      }),
    );
    if (results.some((x) => x.status === 'rejected')) process.exitCode = 1;
    await httpClosed;
    try {
      await prisma.$disconnect();
    } catch {
      process.exitCode = 1;
    }
  })();
  return shutdownTask;
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

async function listenHttp() {
  await new Promise((resolve, reject) => {
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    server.once('listening', onListening);
    server.once('error', onError);
    server.listen(PORT, '127.0.0.1');
  });
  server.on('error', (error) => {
    console.error('[HTTP SERVER ERROR]', error?.code ?? 'ERROR');
    void shutdown('SERVER_ERROR').finally(() => process.exit(1));
  });
}

async function boot() {
  // PrismaPg establishes its connection lazily, so query the DB before binding.
  await prisma.$queryRaw`SELECT 1`;
  if (shuttingDown) return;
  // EADDRINUSE must stop this process BEFORE any monitor/Telegram worker starts.
  await listenHttp();
  if (shuttingDown) return;
  await startTestingWorker();
  if (shuttingDown) return;
  startSessionCleanup();
  startPushDeliveryWorker();
  startTelegramWorker();
  if (process.env.MONITOR_SCHEDULER_ENABLED !== 'false') startMonitorScheduler();
  if (shuttingDown) return;
  ready = true;
  console.log('Backend running at http://127.0.0.1:' + PORT);
}

void boot().catch(async (error) => {
  console.error('[STARTUP FAILED]', error?.code ?? error?.name ?? 'ERROR');
  try {
    await shutdown('STARTUP_FAILED');
  } catch {
    /* logged above */
  }
  process.exit(1);
});
