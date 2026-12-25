// Cross-platform test discovery. Includes nested test/audit when present.
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = process.cwd();
const tests = [];
const ci = process.argv.includes('--ci');
function scan(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) scan(full);
    else if (item.isFile() && item.name.endsWith('.test.js')) {
      const rel=relative(root, full).replaceAll('\\','/');
      if (ci || !rel.startsWith('test/audit/') || rel.endsWith('unit.audit.test.js')) tests.push(rel);
    }
  }
}
scan(join(root, 'test'));
tests.sort();
if (!tests.length) { console.error('No test files found'); process.exit(1); }
const res = spawnSync(process.execPath, ['--test', ...tests], { cwd: root, stdio: 'inherit', windowsHide: true });
if (res.error) { console.error(res.error.message); process.exit(1); }
process.exit(res.status ?? 1);
