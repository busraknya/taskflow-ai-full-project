-- A task event must belong to the same workspace as its task.
-- Why: each workspace trains its risk model on its own events; an event filed
-- under another workspace would leak history into the wrong model.
SELECT e."workspaceId", e."taskId", e.id AS "eventId", t."workspaceId" AS "taskWorkspaceId"
FROM "TaskEvent" e
JOIN "Task" t ON t.id = e."taskId"
WHERE e."workspaceId" <> t."workspaceId";
