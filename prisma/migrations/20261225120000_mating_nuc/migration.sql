-- Groups made before the mating nuc was built in get it after their nuc, with the same questions.
UPDATE "HiveType" SET "sortOrder" = "sortOrder" + 1
WHERE "sortOrder" > (SELECT nuc."sortOrder" FROM "HiveType" AS nuc WHERE nuc."groupId" = "HiveType"."groupId" AND nuc."key" = 'nuc');

INSERT INTO "HiveType" ("id", "groupId", "key", "name", "drawing", "stingless", "sortOrder")
SELECT replace(gen_random_uuid()::text, '-', ''), "groupId", 'mating', 'Mating nuc', 'mating', false, "sortOrder" + 1
FROM "HiveType" WHERE "key" = 'nuc';

INSERT INTO "QuestionHiveType" ("questionId", "typeId")
SELECT asked."questionId", mating."id"
FROM "QuestionHiveType" AS asked
JOIN "HiveType" AS nuc ON nuc."id" = asked."typeId" AND nuc."key" = 'nuc'
JOIN "HiveType" AS mating ON mating."groupId" = nuc."groupId" AND mating."key" = 'mating';
