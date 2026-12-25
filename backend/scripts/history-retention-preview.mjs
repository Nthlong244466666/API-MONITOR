// Safe dry-run, no deletion; loads env from backend/.env via dotenv.
import { prisma } from '../src/lib/prisma.js';
import { historyRetentionPreview } from '../src/jobs/historyRetention.js';
try {
  const counts = await historyRetentionPreview();
  console.log(JSON.stringify(counts, null, 2));
} catch (error) {
  console.error('[HISTORY PREVIEW ERROR]', error?.code || error?.message || 'UNEXPECTED');
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
