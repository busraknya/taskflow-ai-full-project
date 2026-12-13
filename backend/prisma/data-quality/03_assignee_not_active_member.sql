-- Open tasks may only be assigned to active members of their workspace.
-- Why: an assignee from outside the workspace means data crossed a tenant
-- boundary or a removed member still holds work nobody else sees as theirs.
SELECT t."workspaceId", t.id AS "taskId", t."assigneeId"
FROM "Task" t
WHERE t."deletedAt" IS NULL
  AND t."assigneeId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMembership" m
    WHERE m."workspaceId" = t."workspaceId"
      AND m."userId" = t."assigneeId"
      AND m.status = 'ACTIVE'
  );
