-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN     "familyCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill: a session started when the oldest token of its family was created
-- (rows without a family are sessions of their own).
UPDATE "RefreshToken" AS t
SET "familyCreatedAt" = f.started
FROM (
  SELECT "familyId", MIN("createdAt") AS started
  FROM "RefreshToken"
  WHERE "familyId" IS NOT NULL
  GROUP BY "familyId"
) AS f
WHERE t."familyId" = f."familyId";

UPDATE "RefreshToken" SET "familyCreatedAt" = "createdAt" WHERE "familyId" IS NULL;
