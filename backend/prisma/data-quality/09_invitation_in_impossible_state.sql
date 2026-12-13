-- An invitation is pending, accepted, revoked or expired: never two at once.
-- Why: invitations are the only way into an invite-only server; contradictory
-- states make it unclear whether a link should still work.
SELECT "workspaceId", id AS "invitationId", problem
FROM (
  SELECT "workspaceId", id,
    CASE
      WHEN "acceptedAt" IS NOT NULL AND "revokedAt" IS NOT NULL THEN 'accepted and revoked'
      WHEN "expiresAt" <= "createdAt" THEN 'expires before it was created'
      WHEN "acceptedAt" > "expiresAt" THEN 'accepted after it expired'
    END AS problem
  FROM "WorkspaceInvitation"
) i
WHERE problem IS NOT NULL;
