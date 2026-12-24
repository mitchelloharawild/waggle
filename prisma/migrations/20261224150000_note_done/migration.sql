-- AlterTable
ALTER TABLE "Inspection" ADD COLUMN     "noteDoneAt" TIMESTAMP(3);

-- Until now only the note of the latest inspection was shown. The others count as done.
UPDATE "Inspection" AS i SET "noteDoneAt" = i."inspectedAt"
WHERE i."nextNote" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "Inspection" AS later
  WHERE later."colonyId" = i."colonyId" AND later."deletedAt" IS NULL AND (
    later."inspectedAt" > i."inspectedAt" OR (later."inspectedAt" = i."inspectedAt" AND later."createdAt" > i."createdAt")
  )
);
