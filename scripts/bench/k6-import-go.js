import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

// Concurrent streaming import benchmark: IMPORT_MODE=preview_csv|preview_xlsx|commit_csv|commit_xlsx
const BASE_URL = __ENV.BASE_URL || 'http://api:8080';
const IMPORT_MODE = __ENV.IMPORT_MODE || 'preview_csv';
const FILE_PATH = __ENV.FILE_PATH || '/data/bench-valid-12mb.csv';
const FILE_NAME = FILE_PATH.split('/').pop();
const FILE_MIME = FILE_NAME.endsWith('.xlsx')
  ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  : 'text/csv';
const IS_COMMIT = IMPORT_MODE.startsWith('commit_');
const JOB_TIMEOUT_MS = 600_000;
const failure = (what, res) => new Error(`${what}: ${res.status} ${String(res.body).slice(0, 300)}`); // no body after a timeout

const fileBytes = open(FILE_PATH, 'b');
const admittedLatency = new Trend('import_admitted_duration', true);
const jobLatency = new Trend('import_job_duration', true);

export const options = IS_COMMIT
  ? { vus: 1, iterations: 1 }
  : { vus: Number(__ENV.VUS || '5'), duration: __ENV.DURATION || '25s' };

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: 'dev-admin@agriscan.invalid', password: 'AgriScan-dev-only-2026!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  if (res.status !== 200) throw failure('setup login failed', res);
  return { token: res.json('access_token') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const filePart = http.file(fileBytes, FILE_NAME, FILE_MIME);
  const prevRes = http.post(
    `${BASE_URL}/api/v1/imports/preview`,
    { mode: 'create', file: filePart },
    { headers, timeout: IS_COMMIT ? '120s' : '60s', tags: { endpoint: 'import_preview' } }
  );

  if (!IS_COMMIT) {
    if (prevRes.status === 200) admittedLatency.add(prevRes.timings.duration);
    check(prevRes, {
      'preview 200 & zero failed rows': (r) =>
        r.status === 200 && (r.json('failed_rows') || []).length === 0,
      'throttled 429': (r) => r.status === 429,
    });
    sleep(0.2);
    return;
  }

  if (prevRes.status !== 200) throw failure('preview failed', prevRes);
  sleep(0.6); // respect 2 req/s IP limiter between preview and commit

  const commitStartedAt = Date.now();
  const commitRes = http.post(
    `${BASE_URL}/api/v1/imports`,
    {
      mode: 'create',
      file: filePart,
      preview_token: prevRes.json('preview_token'),
      confirmed_duplicate_ids: JSON.stringify(prevRes.json('duplicate_sample_ids') || []),
      duplicate_policy: 'skip',
    },
    { headers, timeout: '180s', tags: { endpoint: 'import_commit' } }
  );
  if (commitRes.status !== 202) throw failure('commit failed', commitRes);
  admittedLatency.add(commitRes.timings.duration);

  // The rows are saved in the background. Asking for the job has no request limit.
  const jobURL = `${BASE_URL}/api/v1/imports/${commitRes.json('id')}`;
  let job;
  for (;;) {
    job = http.get(jobURL, { headers, tags: { endpoint: 'import_job' } });
    if (job.status !== 200) throw failure('job failed to load', job);
    if (!['queued', 'processing'].includes(job.json('status'))) break;
    if (Date.now() - commitStartedAt > JOB_TIMEOUT_MS) throw failure(`import not finished after ${JOB_TIMEOUT_MS} ms`, job);
    sleep(0.1);
  }
  jobLatency.add(Date.now() - commitStartedAt);

  const saved = check(job, {
    'job completed & zero failed rows': (r) => r.json('status') === 'completed' && r.json('failed_count') === 0,
  });
  if (!saved) throw failure('import failed', job);
}
