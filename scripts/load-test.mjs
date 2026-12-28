// Run against a running API: API_URL=http://localhost:5000 TENANT_ID=load-test API_KEY=... node scripts/load-test.mjs
const base = process.env.API_URL || 'http://localhost:5000';
const tenant = process.env.TENANT_ID || 'load-test';
const key = process.env.API_KEY || 'dev_tenant_key_change_me';
const concurrency = Number(process.env.CONCURRENCY || 1000);
const headers = { 'content-type': 'application/json', 'x-tenant-id': tenant, 'x-api-key': key };
const workflow = await fetch(`${base}/api/workflows`, { method: 'POST', headers, body: JSON.stringify({ name: `Load test ${Date.now()}`, nodes: [{ id: 'a', data: { label: 'No-op', action: 'log', retries: 0 } }], edges: [] }) });
if (!workflow.ok) throw new Error(`Workflow creation failed (${workflow.status}): ${await workflow.text()}`);
const { _id } = await workflow.json();
const start = Date.now(); let ok = 0; let failed = 0; let cursor = 0;
async function worker() { while (true) { const i = cursor++; if (i >= concurrency) return; try { const response = await fetch(`${base}/api/workflows/${_id}/run`, { method: 'POST', headers, body: '{}' }); if (response.ok) ok++; else failed++; } catch { failed++; } } }
await Promise.all(Array.from({ length: Math.min(concurrency, 100) }, worker));
const elapsed = Date.now() - start;
console.log(JSON.stringify({ submitted: concurrency, accepted: ok, failed, elapsedMs: elapsed, requestsPerSecond: Number((ok / (elapsed / 1000)).toFixed(1)), note: 'This is an HTTP submission test, not proof of 1,000 simultaneous workflow executions.' }, null, 2));
