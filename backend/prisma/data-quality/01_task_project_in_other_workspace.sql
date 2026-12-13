-- A task's workspace must be its project's workspace.
-- Why: the database has no constraint for this; only application code keeps
-- tasks inside their tenant. A mismatch would show one organisation's task on
-- another organisation's board.
SELECT t."workspaceId", t.id AS "taskId", p."workspaceId" AS "projectWorkspaceId"
FROM "Task" t
JOIN "Project" p ON p.id = t."projectId"
WHERE t."workspaceId" <> p."workspaceId";
