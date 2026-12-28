import http from 'k6/http';
import { check, sleep } from 'k6';
const base = __ENV.API_URL || 'http://localhost:5000';
const tenant = __ENV.TENANT_ID || 'load-test';
const key = __ENV.API_KEY || 'dev_tenant_key_change_me';
export const options = {
  scenarios: {
    workflow_submissions: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 1000),
      duration: __ENV.DURATION || '30s',
      gracefulStop: '10s'
    }
  },
  thresholds: { http_req_failed: ['rate<0.05'], http_req_duration: ['p(95)<2000'] }
};
const headers = { 'Content-Type': 'application/json', 'x-tenant-id': tenant, 'x-api-key': key };
let workflowId;
export function setup() {
  const created = http.post(`${base}/api/workflows`, JSON.stringify({ name: `k6 ${Date.now()}`, nodes: [{ id: 'one', data: { action: 'log', label: 'Load task', retries: 0 } }], edges: [] }), { headers });
  check(created, { 'workflow created': (r) => r.status === 201 });
  return { workflowId: created.json('_id') };
}
export default function (data) {
  const response = http.post(`${base}/api/workflows/${data.workflowId}/run`, '{}', { headers });
  check(response, { 'run accepted': (r) => r.status === 202 });
  sleep(0.1);
}
