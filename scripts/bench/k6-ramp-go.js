import http from 'k6/http';
import { check } from 'k6';

// Go benchmark script: TARGET=read (default) | dashboard | login
const BASE_URL = __ENV.BASE_URL || 'http://api:8080';
const TARGET = __ENV.TARGET || 'read';
const TARGET_RPS = Number(__ENV.TARGET_RPS || '50');
const DURATION = __ENV.DURATION || '20s';
const PRE_VUS = Number(__ENV.PRE_VUS || '60');
const MAX_VUS = Number(__ENV.MAX_VUS || '300');

const REGIONS = ['Central', 'Northern', 'Northeastern', 'Eastern', 'Western', 'Southern'];
const STATUSES = ['completed', 'in_progress', 'pending', 'flagged'];
const SUBTYPES = ['Rice', 'Maize', 'Peanut', 'Chili', 'Cassava', 'Soybean'];
const FOOD_FEED = ['food', 'feed'];
const LOGIN_HEADERS = { 'Content-Type': 'application/json' };
const ADMIN_CREDS = JSON.stringify({
  email: 'dev-admin@agriscan.invalid',
  password: 'AgriScan-dev-only-2026!',
});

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

function login(email, password) {
  const res = http.post(`${BASE_URL}/api/v1/auth/login`, JSON.stringify({ email, password }), {
    headers: LOGIN_HEADERS,
    tags: { endpoint: 'setup_login' },
  });
  if (res.status !== 200) throw new Error(`login failed (${email}): ${res.status} ${res.body}`);
  return res.json('access_token');
}

export function setup() {
  if (TARGET === 'login') return {};
  const adminToken = login('dev-admin@agriscan.invalid', 'AgriScan-dev-only-2026!');
  if (TARGET === 'dashboard') return { adminToken };
  return {
    adminToken,
    researcherToken: login('dev-researcher-a@agriscan.invalid', 'AgriScan-dev-only-2026!'),
  };
}

export default function (data) {
  let res;
  if (TARGET === 'login') {
    res = http.post(`${BASE_URL}/api/v1/auth/login`, ADMIN_CREDS, {
      headers: LOGIN_HEADERS,
      tags: { endpoint: 'auth_login' },
    });
  } else if (TARGET === 'dashboard') {
    res = http.get(`${BASE_URL}/api/v1/dashboard`, {
      headers: { Authorization: `Bearer ${data.adminToken}` },
      tags: { endpoint: 'dashboard_internal' },
    });
  } else {
    const iter = __ITER + __VU * 997;
    const isAdmin = iter % 2 === 0;
    const headers = { Authorization: `Bearer ${isAdmin ? data.adminToken : data.researcherToken}` };
    const bucket = iter % 20;
    let url;
    let tag;

    if (bucket < 8) {
      url = `${BASE_URL}/api/v1/samples?page=${1 + (iter % 3)}&page_size=25&region=${REGIONS[iter % 6]}&status=${STATUSES[iter % 4]}`;
      tag = 'samples_list_filter';
    } else if (bucket < 13) {
      url = `${BASE_URL}/api/v1/samples?search=${SUBTYPES[iter % 6]}&food_feed_type=${FOOD_FEED[iter % 2]}&from=2025-03-01&to=2026-09-01&page=1&page_size=25`;
      tag = 'samples_search_date';
    } else if (bucket < 18) {
      const sampleId = `BENCH-${String(1 + (iter % (isAdmin ? 3000 : 2000))).padStart(5, '0')}`;
      url = `${BASE_URL}/api/v1/sample-details?sample_id=${sampleId}`;
      tag = 'sample_detail';
    } else {
      url = `${BASE_URL}/api/v1/sample-filter-options`;
      tag = 'sample_filter_options';
    }
    res = http.get(url, { headers, tags: { endpoint: tag } });
  }

  check(res, {
    'status is 200': (r) => r.status === 200,
    'status is 429': (r) => r.status === 429,
  });
}
