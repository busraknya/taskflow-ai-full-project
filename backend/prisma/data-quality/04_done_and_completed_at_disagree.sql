-- A task is DONE exactly when it has a completion time.
-- Why: "finished on time or late" is the label the risk model learns from;
-- a DONE task without completedAt (or the reverse) corrupts that label.
SELECT "workspaceId", id AS "taskId", status, "completedAt"
FROM "Task"
WHERE (status = 'DONE') <> ("completedAt" IS NOT NULL);
