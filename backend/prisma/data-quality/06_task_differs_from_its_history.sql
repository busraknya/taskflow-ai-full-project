-- A task's current fields must equal what its event history says.
-- Why: the risk model rebuilds every task from its events (event sourcing).
-- For each field the latest event that sets it wins: the baseline (CREATED or
-- SNAPSHOT) or a later *_CHANGED event. A task without a baseline has no
-- usable history at all.
WITH latest AS (
  SELECT DISTINCT ON (e."taskId", f.field)
    e."taskId", f.field, e."newValue" ->> f.field AS value
  FROM "TaskEvent" e
  JOIN (VALUES
    ('status', 'STATUS_CHANGED'),
    ('assigneeId', 'ASSIGNEE_CHANGED'),
    ('priority', 'PRIORITY_CHANGED'),
    ('dueDate', 'DUE_DATE_CHANGED')
  ) AS f(field, change) ON e.type::text IN ('CREATED', 'SNAPSHOT', f.change)
  ORDER BY e."taskId", f.field, e.seq DESC
),
history AS (
  SELECT "taskId",
    max(value) FILTER (WHERE field = 'status') AS status,
    max(value) FILTER (WHERE field = 'assigneeId') AS "assigneeId",
    max(value) FILTER (WHERE field = 'priority') AS priority,
    max(value) FILTER (WHERE field = 'dueDate') AS "dueDate"
  FROM latest
  GROUP BY "taskId"
),
baseline AS (
  SELECT DISTINCT "taskId"
  FROM "TaskEvent"
  WHERE type IN ('CREATED', 'SNAPSHOT')
)
SELECT t."workspaceId", t.id AS "taskId",
  CASE
    WHEN b."taskId" IS NULL THEN 'no history'
    WHEN h.status IS DISTINCT FROM t.status::text THEN 'status'
    WHEN h."assigneeId" IS DISTINCT FROM t."assigneeId" THEN 'assignee'
    WHEN h.priority::int IS DISTINCT FROM t.priority THEN 'priority'
    ELSE 'due date'
  END AS "differsIn"
FROM "Task" t
LEFT JOIN baseline b ON b."taskId" = t.id
LEFT JOIN history h ON h."taskId" = t.id
WHERE b."taskId" IS NULL
   OR h.status IS DISTINCT FROM t.status::text
   OR h."assigneeId" IS DISTINCT FROM t."assigneeId"
   OR h.priority::int IS DISTINCT FROM t.priority
   OR (h."dueDate"::timestamptz AT TIME ZONE 'UTC') IS DISTINCT FROM t."dueDate";
