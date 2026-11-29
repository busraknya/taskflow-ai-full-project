# Load test

`board.js` simulates people working on a board: each virtual user signs in with its own account, opens a column (first page of 50 tasks), opens a task and comments on one in ten iterations, then waits one second.

Run it only against a **disposable** installation: it creates comments, and it needs `TRUST_PROXY_HOPS=1` so that each simulated user gets its own client IP (otherwise the per-IP rate limit of 600 requests per minute applies to all of them together, which is the intended production behaviour).

1. Start a separate stack with `TRUST_PROXY_HOPS=1` and seed a workspace, a project, tasks and accounts `load1@example.test` … `load50@example.test` (password `Password123`) as active members.
2. Run k6 on the stack's Docker network:

   ```bash
   docker run --rm --network <project>_default -v "$PWD/tools/loadtest:/scripts" \
     -e WORKSPACE_ID=<workspace id> -e PROJECT_ID=<project uuid> \
     grafana/k6:0.54.0 run /scripts/board.js
   ```

## Measured result (28 November 2026)

Docker Desktop on an Apple-silicon laptop, one backend container, PostgreSQL 16 and Redis 7 from the default Compose file, 20,000 tasks in one project, 50 concurrent users for 60 seconds after a 30-second ramp:

| Request | Median | p95 | p99 |
|---|---|---|---|
| Board column (50 tasks) | 21 ms | 49 ms | 62 ms |
| Task detail | 14 ms | 34 ms | 41 ms |
| Add comment | 9 ms | 35 ms | 48 ms |

About 80 requests per second in total, 0 failed requests in two consecutive runs. An earlier run directly after a misconfigured test had 0.57 % failed list requests, which did not reproduce. These are numbers for this workload on this machine, not a capacity guarantee: per-user limits (300 reads and 120 writes per minute) cap how fast one account can go, and the result depends on the server.
