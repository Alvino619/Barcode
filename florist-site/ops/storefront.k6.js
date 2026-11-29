import http from 'k6/http';
import { check, sleep } from 'k6';

// Run only against an explicitly authorized isolated fixture; this is read-only.
const base = __ENV.BASE_URL;
if (!base || !/^https?:\/\//.test(base)) throw new Error('Set BASE_URL to the authorized fixture origin');

export const options = {
  scenarios: {
    storefront: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 2),
      duration: __ENV.DURATION || '30s',
    },
  },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<2000'] },
};

export default function () {
  const response = http.get(`${base.replace(/\/$/, '')}/`, { tags: { name: 'storefront' } });
  check(response, { 'storefront returns 200': (r) => r.status === 200 });
  sleep(1);
}
