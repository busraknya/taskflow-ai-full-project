-- Deleting a project deletes its tasks.
-- Why: a live task in a deleted project has no board, yet it would still be
-- reachable by id and show up in workspace-wide task lists.
SELECT t."workspaceId", t.id AS "taskId", p.id AS "projectId"
FROM "Task" t
JOIN "Project" p ON p.id = t."projectId"
WHERE p."deletedAt" IS NOT NULL
  AND t."deletedAt" IS NULL;
