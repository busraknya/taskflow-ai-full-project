-- Test fixture: a "check" that tries to change data (advances a sequence); the read-only transaction must refuse it.
SELECT nextval('"TaskEvent_seq_seq"')::text AS "workspaceId"
