import http from 'k6/http';
import { check } from 'k6';

// Equivalent 4-endpoint authenticated read/filter ramp for agriscan-pro (Django V2).
const BASE_URL = __ENV.BASE_URL || 'http://django-backend:8000';
const TARGET_RPS = Number(__ENV.TARGET_RPS || '10');
const DURATION = __ENV.DURATION || '20s';
const PRE_VUS = Number(__ENV.PRE_VUS || '40');
const MAX_VUS = Number(__ENV.MAX_VUS || '400');

const REGIONS = ['Central', 'Northern', 'Northeastern', 'Eastern', 'Western', 'Southern'];
const STATUSES = ['completed', 'in_progress', 'pending', 'flagged'];
const SUBTYPES = ['Rice', 'Maize', 'Peanut', 'Chili', 'Cassava', 'Soybean'];

export const options = {
  scenarios: {
    step_load: {
      executor: 'constant-arrival-rate',
      rate: TARGET_RPS,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: MAX_VUS,
    },
  },
};

function login(username, password) {
  const res = http.post(`${BASE_URL}/api/accounts/login/`, JSON.stringify({ username, password }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'setup_login' },
  });
  if (res.status !== 200) throw new Error(`django login failed (${username}): ${res.status} ${res.body}`);
  return res.json('access');
}

export function setup() {
  return {
    adminToken: __ENV.ADMIN_TOKEN || login('dev-admin@agriscan.invalid', 'AgriScan-dev-only-2026!'),
    researcherToken:
      __ENV.RESEARCHER_TOKEN || login('dev-researcher-a@agriscan.invalid', 'AgriScan-dev-only-2026!'),
  };
}

export default function (data) {
  const iter = __ITER + __VU * 997;
  const isAdmin = iter % 2 === 0;
  const headers = { Authorization: `Bearer ${isAdmin ? data.adminToken : data.researcherToken}` };
  const bucket = iter % 20;
  let url;
  let tag;

  if (bucket < 8) {
    url = `${BASE_URL}/api/samples/?region=${REGIONS[iter % 6]}&status=${STATUSES[iter % 4]}`;
    tag = 'django_samples_list_filter';
  } else if (bucket < 13) {
    url = `${BASE_URL}/api/samples/?search=${SUBTYPES[iter % 6]}&date_from=2025-03-01&date_to=2026-09-01`;
    tag = 'django_samples_search_date';
  } else if (bucket < 18) {
    const sampleId = `BENCH-${String(1 + (iter % (isAdmin ? 3000 : 2000))).padStart(5, '0')}`;
    url = `${BASE_URL}/api/samples/${sampleId}/`;
    tag = 'django_sample_detail';
  } else {
    url = `${BASE_URL}/api/samples/statistics/`;
    tag = 'django_statistics';
  }

  const res = http.get(url, { headers, timeout: '30s', tags: { endpoint: tag } });
  check(res, {
    'status is 200': (r) => r.status === 200,
    'status is 429': (r) => r.status === 429,
  });
}
