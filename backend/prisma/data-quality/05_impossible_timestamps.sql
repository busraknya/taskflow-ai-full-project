-- Things cannot happen before the task existed.
-- Why: negative durations ("finished 3 days before it was created") break the
-- time-based features of the risk model. One minute of slack covers the gap
-- between the application clock and the database clock at creation.
SELECT t."workspaceId", t.id AS "taskId", 'completedAt before createdAt' AS problem
FROM "Task" t
WHERE t."completedAt" < t."createdAt"
UNION ALL
SELECT DISTINCT t."workspaceId", t.id, 'event before createdAt'
FROM "Task" t
JOIN "TaskEvent" e ON e."taskId" = t.id
WHERE e."occurredAt" < t."createdAt" - INTERVAL '1 minute';
