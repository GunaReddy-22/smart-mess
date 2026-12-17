import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

test('Phase 2 six-step scan service enforces all 6 checks and plain-language codes', () => {
  const scanSrc = fs.readFileSync(path.join(projectRoot, 'backend/src/services/scan.service.ts'), 'utf8');
  for (const code of [
    'MEAL_WINDOW_CLOSED',
    'INVALID_QR',
    'ACCOUNT_INACTIVE',
    'WRONG_MESS',
    'RECENTLY_SCANNED',
    'ALREADY_EATEN',
    'ENTRY_GRANTED',
  ]) {
    assert.ok(scanSrc.includes(code), `Missing scan result code: ${code}`);
  }
  assert.ok(scanSrc.includes('RECENT_SCAN_DEBOUNCE_SECONDS = 15'));
});

test('Phase 2 Student Pass encodes only opaque qrToken with Level H error correction and tracks saved token', () => {
  const passSrc = fs.readFileSync(
    path.join(projectRoot, 'frontend/src/pages/student/MessPassCard.tsx'),
    'utf8'
  );
  assert.ok(passSrc.includes('value={student.qrToken}'), 'QR must encode only opaque qrToken');
  assert.ok(passSrc.includes('level="H"'), 'QR must use Level H error correction');
  assert.ok(passSrc.includes('html2canvas'), 'Must support PNG pass download');
  assert.ok(passSrc.includes('messpass_saved_qr_'), 'Must store saved QR token for rotation notice');
});

test('Phase 2 & 3 Vendor Scanner includes html5-qrcode, 4s debounce, Wake Lock, manual override, and IndexedDB offline sync', () => {
  const vendorSrc = fs.readFileSync(
    path.join(projectRoot, 'frontend/src/pages/vendor/VendorScannerPage.tsx'),
    'utf8'
  );
  assert.ok(vendorSrc.includes('Html5Qrcode'));
  assert.ok(vendorSrc.includes('CLIENT_DEBOUNCE_MS = 4000'));
  assert.ok(vendorSrc.includes('wakeLock'));
  assert.ok(vendorSrc.includes('/api/vendor/sync-offline'));
  assert.ok(vendorSrc.includes('manualOverride: true'));
});

test('Phase 3 OCW Governance includes ExcelJS billing export, meal timings, date overrides, student controls, and WebSocket live updates', () => {
  const reportSrc = fs.readFileSync(path.join(projectRoot, 'backend/src/services/report.service.ts'), 'utf8');
  const govSrc = fs.readFileSync(path.join(projectRoot, 'backend/src/routes/adminGovernance.routes.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(projectRoot, 'frontend/src/App.tsx'), 'utf8');

  assert.ok(reportSrc.includes("import ExcelJS from 'exceljs'"));
  assert.ok(govSrc.includes("router.patch('/student/:roll'"));
  assert.ok(govSrc.includes("router.put('/meal-timings'"));
  assert.ok(govSrc.includes("router.get('/reports/export'"));
  for (const route of ['/student', '/vendor', '/admin/overview', '/admin/students', '/admin/roster', '/admin/timings', '/admin/reports', '/admin/audit']) {
    assert.ok(appSrc.includes(route), `Missing frontend route: ${route}`);
  }
});

test('Section 9 extended schema tables, date_overrides, and extended API routes are implemented', () => {
  const schema = fs.readFileSync(path.join(projectRoot, 'backend/prisma/schema.prisma'), 'utf8');
  for (const table of [
    'students',
    'meal_logs',
    'mess_config',
    'staff_users',
    'audit_logs',
    'date_overrides',
    'rebate_requests',
    'guest_coupons',
    'meal_opt_outs',
    'mess_swap_requests',
    'menu_schedules',
    'meal_feedback',
  ]) {
    assert.ok(schema.includes(`@@map("${table}")`), `Missing Prisma table mapping: ${table}`);
  }

  const extSrc = fs.readFileSync(path.join(projectRoot, 'backend/src/routes/extended.routes.ts'), 'utf8');
  for (const endpoint of [
    '/student/rebate',
    '/student/rebate/cancel',
    '/student/opt-out',
    '/student/feedback',
    '/admin/guest-coupon',
    '/admin/date-overrides',
  ]) {
    assert.ok(extSrc.includes(endpoint), `Missing extended endpoint: ${endpoint}`);
  }
});

test('Production deployment infrastructure and PWA offline assets exist', () => {
  for (const relPath of [
    'docker-compose.yml',
    'backend/Dockerfile',
    'frontend/Dockerfile',
    'nginx/nginx.conf',
    'frontend/public/manifest.webmanifest',
    'frontend/public/sw.js',
  ]) {
    assert.ok(fs.existsSync(path.join(projectRoot, relPath)), `Missing required file: ${relPath}`);
  }
  const mainTsx = fs.readFileSync(path.join(projectRoot, 'frontend/src/main.tsx'), 'utf8');
  assert.ok(mainTsx.includes('serviceWorker'), 'Service worker must be registered in main.tsx');
});

test('heydamir/unslop UI discipline: unified SVG icons, reduced-motion, no transition-all, no animate-pulse, no shadow-lg', () => {
  const tokensCss = fs.readFileSync(path.join(projectRoot, 'frontend/src/styles/tokens.css'), 'utf8');
  assert.ok(tokensCss.includes('prefers-reduced-motion'), 'tokens.css must respect prefers-reduced-motion');

  for (const uiFile of ['Icons.tsx', 'SegmentedControl.tsx', 'MealRow.tsx', 'TableSkeleton.tsx']) {
    assert.ok(
      fs.existsSync(path.join(projectRoot, 'frontend/src/components/ui', uiFile)),
      `Missing UI component: ${uiFile}`
    );
  }

  const srcFiles = walkFiles(path.join(projectRoot, 'frontend/src'), ['.tsx', '.ts', '.css']);
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(projectRoot, file);
    assert.ok(!content.includes('transition-all'), `Unslop violation (transition-all) in ${rel}`);
    assert.ok(!content.includes('animate-pulse'), `Unslop violation (animate-pulse) in ${rel}`);
    assert.ok(!content.includes('shadow-lg'), `Unslop violation (shadow-lg) in ${rel}`);
  }
});
