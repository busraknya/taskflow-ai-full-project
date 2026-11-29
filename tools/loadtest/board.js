// TaskFlow board workload for k6 (https://k6.io).
//
// Each virtual user signs in with its own account and opens board columns,
// task details and occasionally comments, with one second of think time.
// Run it against a disposable installation; see tools/loadtest/README.md.
//
//   docker run --rm --network <compose-network> -v "$PWD/tools/loadtest:/scripts" \
//     -e BASE_URL=http://backend:4000/api/v1 -e WORKSPACE_ID=... -e PROJECT_ID=... \
//     grafana/k6:0.54.0 run /scripts/board.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://backend:4000/api/v1';
const WS = __ENV.WORKSPACE_ID;
const PROJECT = __ENV.PROJECT_ID;
const USERS = Number(__ENV.USERS || 50);
const PASSWORD = __ENV.PASSWORD || 'Password123';
// Accounts load1@example.test … load<USERS>@example.test must exist.
const email = (i) => `${__ENV.EMAIL_PREFIX || 'load'}${i}@example.test`;
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

export const options = {
  setupTimeout: '120s',
  stages: [
    { duration: '30s', target: USERS },
    { duration: '60s', target: USERS },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:list}': ['p(95)<500'],
    'http_req_duration{name:detail}': ['p(95)<500'],
    'http_req_duration{name:comment}': ['p(95)<800'],
  },
};

// The backend trusts one proxy hop in this setup (TRUST_PROXY_HOPS=1), so a
// distinct X-Forwarded-For per user models people on different networks.
const ipFor = (group, i) => `10.${group}.${Math.floor(i / 250)}.${(i % 250) + 1}`;

export function setup() {
  if (!WS || !PROJECT) throw new Error('Set WORKSPACE_ID and PROJECT_ID.');
  const tokens = [];
  for (let i = 1; i <= USERS; i++) {
    const res = http.post(`${BASE}/auth/mobile/login`, JSON.stringify({ email: email(i), password: PASSWORD }), {
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ipFor(1, i) },
      tags: { name: 'login' },
    });
    if (res.status !== 200) throw new Error(`login ${i} failed: ${res.status}`);
    tokens.push(res.json('accessToken'));
  }
  return { tokens };
}

export default function (data) {
  const n = (__VU - 1) % USERS;
  const headers = { Authorization: `Bearer ${data.tokens[n]}`, 'X-Forwarded-For': ipFor(2, n), 'Content-Type': 'application/json' };
  const status = STATUSES[Math.floor(Math.random() * STATUSES.length)];
  const list = http.get(`${BASE}/workspaces/${WS}/tasks?projectId=${PROJECT}&status=${status}&limit=50`, { headers, tags: { name: 'list' } });
  const ok = check(list, { 'list 200': (r) => r.status === 200 });
  const items = ok ? list.json('items') : [];
  if (items.length > 0) {
    const task = items[Math.floor(Math.random() * items.length)];
    check(http.get(`${BASE}/workspaces/${WS}/tasks/${task.id}`, { headers, tags: { name: 'detail' } }), { 'detail 200': (r) => r.status === 200 });
    if (Math.random() < 0.1) {
      const comment = http.post(`${BASE}/workspaces/${WS}/tasks/${task.id}/comments`, JSON.stringify({ body: 'Load test comment' }), { headers, tags: { name: 'comment' } });
      check(comment, { 'comment 201': (r) => r.status === 201 });
    }
  }
  sleep(1);
}
