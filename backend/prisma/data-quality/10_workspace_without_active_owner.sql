-- Every workspace has at least one active owner.
-- Why: only owners can manage roles and the workspace itself; without one the
-- team is locked out of its own settings.
SELECT w.id AS "workspaceId", w.name
FROM "Workspace" w
WHERE w."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkspaceMembership" m
    WHERE m."workspaceId" = w.id
      AND m.role = 'OWNER'
      AND m.status = 'ACTIVE'
  );
