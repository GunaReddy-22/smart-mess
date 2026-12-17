/**
 * Phase 4 Load Test: Simulates 50 concurrent scans/sec against POST /api/vendor/scan
 * and reports p50, p95, p99 latency against the 150 ms budget (Spec Section 7 & 10.2).
 *
 * Usage:
 *   API_URL=http://localhost:4000 VENDOR_TOKEN=<jwt> node tests/load-test-scans.mjs
 */

const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const VENDOR_TOKEN = process.env.VENDOR_TOKEN ?? '';
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 50);
const TOTAL_REQUESTS = Number(process.env.TOTAL_REQUESTS ?? 200);

if (!VENDOR_TOKEN) {
  console.log('Set VENDOR_TOKEN (JWT from POST /api/staff/login) to run the live scan load test.');
  console.log('Example: VENDOR_TOKEN="<jwt>" node tests/load-test-scans.mjs');
  process.exit(0);
}

const latencies = [];
const statusCounts = {};

async function sendScan(i) {
  const start = performance.now();
  const res = await fetch(`${API_URL}/api/vendor/scan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${VENDOR_TOKEN}`,
    },
    body: JSON.stringify({
      rollNumber: `ME23B${String(41 + (i % 8)).padStart(3, '0')}`,
      manualOverride: true,
    }),
  });
  await res.text();
  const elapsed = performance.now() - start;
  latencies.push(elapsed);
  statusCounts[res.status] = (statusCounts[res.status] ?? 0) + 1;
}

async function run() {
  console.log(`Running ${TOTAL_REQUESTS} scans at ${CONCURRENCY} concurrency against ${API_URL}...`);
  const t0 = performance.now();
  for (let offset = 0; offset < TOTAL_REQUESTS; offset += CONCURRENCY) {
    const batch = [];
    for (let j = 0; j < CONCURRENCY && offset + j < TOTAL_REQUESTS; j++) {
      batch.push(sendScan(offset + j));
    }
    await Promise.all(batch);
  }
  const totalSec = (performance.now() - t0) / 1000;
  latencies.sort((a, b) => a - b);
  const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))].toFixed(1);

  console.log('\nLoad Test Summary:');
  console.log(`  Throughput: ${(TOTAL_REQUESTS / totalSec).toFixed(1)} req/sec`);
  console.log(`  p50: ${pct(0.5)} ms | p95: ${pct(0.95)} ms | p99: ${pct(0.99)} ms (budget: <150 ms)`);
  console.log('  HTTP Statuses:', statusCounts);
}

run().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
