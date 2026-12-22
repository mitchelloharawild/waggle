-- CreateTable
CREATE TABLE "Group" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "joinFromTag" BOOLEAN NOT NULL DEFAULT false,
    "settingsPin" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colour" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archivedAt" DATETIME,
    CONSTRAINT "Member_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" REAL,
    "lon" REAL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "goodDay" JSONB NOT NULL,
    "followUpDays" INTEGER NOT NULL DEFAULT 7,
    "varroaEveryDays" INTEGER NOT NULL DEFAULT 90,
    "remindersOn" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archivedAt" DATETIME,
    CONSTRAINT "Site_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SiteStage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "siteId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "startMonth" INTEGER NOT NULL,
    "everyDays" INTEGER,
    CONSTRAINT "SiteStage_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SiteReminder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "siteId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SiteReminder_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Weather" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cell" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "fetchedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "HiveType" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "drawing" TEXT NOT NULL,
    "stingless" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" DATETIME,
    CONSTRAINT "HiveType_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Colony" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "siteId" TEXT,
    "name" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "inspectEveryDays" INTEGER,
    "parentId" TEXT,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "endReason" TEXT,
    "combinedIntoId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Colony_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Colony_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Colony_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "HiveType" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Colony_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Colony" ("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "Colony_combinedIntoId_fkey" FOREIGN KEY ("combinedIntoId") REFERENCES "Colony" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "Queen" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "motherId" TEXT,
    "rearedInColonyId" TEXT,
    "origin" TEXT NOT NULL,
    "year" INTEGER,
    "mark" TEXT,
    "breeder" TEXT,
    "line" TEXT,
    "mating" TEXT,
    "matingNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    CONSTRAINT "Queen_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Queen_motherId_fkey" FOREIGN KEY ("motherId") REFERENCES "Queen" ("id") ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT "Queen_rearedInColonyId_fkey" FOREIGN KEY ("rearedInColonyId") REFERENCES "Colony" ("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

-- CreateTable
CREATE TABLE "QueenReign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "queenId" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "fromAt" DATETIME NOT NULL,
    "toAt" DATETIME,
    "openQueenKey" TEXT,
    "openColonyKey" TEXT,
    CONSTRAINT "QueenReign_queenId_fkey" FOREIGN KEY ("queenId") REFERENCES "Queen" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "QueenReign_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "frames" INTEGER,
    "depth" TEXT,
    "status" TEXT NOT NULL DEFAULT 'storage',
    "statusSince" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Asset_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Asset_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "HiveType" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Placement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "assetId" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "role" TEXT,
    "fromAt" DATETIME NOT NULL,
    "toAt" DATETIME,
    "openKey" TEXT,
    CONSTRAINT "Placement_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Placement_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExcluderPlacement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "colonyId" TEXT NOT NULL,
    "belowPlacementId" TEXT NOT NULL,
    "fromAt" DATETIME NOT NULL,
    "toAt" DATETIME,
    CONSTRAINT "ExcluderPlacement_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExcluderPlacement_belowPlacementId_fkey" FOREIGN KEY ("belowPlacementId") REFERENCES "Placement" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HiveEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "colonyId" TEXT,
    "assetId" TEXT,
    "inspectionId" TEXT,
    "memberId" TEXT,
    "deviceId" TEXT,
    "type" TEXT NOT NULL,
    "at" DATETIME NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" DATETIME,
    CONSTRAINT "HiveEvent_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HiveEvent_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HiveEvent_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HiveEvent_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HiveEvent_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Section" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "alwaysOpen" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Section_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "options" JSONB,
    "prefill" TEXT NOT NULL,
    "defaultValue" JSONB,
    "flag" JSONB,
    "everyDays" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archivedAt" DATETIME,
    CONSTRAINT "Question_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Question_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "QuestionHiveType" (
    "questionId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,

    PRIMARY KEY ("questionId", "typeId"),
    CONSTRAINT "QuestionHiveType_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "QuestionHiveType_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "HiveType" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "memberId" TEXT,
    "deviceId" TEXT,
    "tagId" TEXT,
    "startedAt" DATETIME NOT NULL,
    "inspectedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "nextNote" TEXT,
    "deletedAt" DATETIME,
    CONSTRAINT "Inspection_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Inspection_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Inspection_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Answer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inspectionId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "value" JSONB,
    "origin" TEXT NOT NULL,
    "observedAt" DATETIME,
    "label" TEXT NOT NULL,
    "options" JSONB,
    CONSTRAINT "Answer_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Answer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Treatment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventId" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "batch" TEXT,
    "amount" TEXT,
    "startedAt" DATETIME NOT NULL,
    "removeBy" DATETIME,
    "removedAt" DATETIME,
    CONSTRAINT "Treatment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "HiveEvent" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Treatment_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Photo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "inspectionId" TEXT,
    "answerId" TEXT,
    "eventId" TEXT,
    "queenId" TEXT,
    "assetId" TEXT,
    "file" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "takenAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" DATETIME,
    CONSTRAINT "Photo_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Photo_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Photo_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "Answer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Photo_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "HiveEvent" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Photo_queenId_fkey" FOREIGN KEY ("queenId") REFERENCES "Queen" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Photo_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Sensor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "colonyId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "lastValue" REAL,
    "lastAt" DATETIME,
    CONSTRAINT "Sensor_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Reading" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sensorId" TEXT NOT NULL,
    "at" DATETIME NOT NULL,
    "value" REAL NOT NULL,
    CONSTRAINT "Reading_sensorId_fkey" FOREIGN KEY ("sensorId") REFERENCES "Sensor" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "assetId" TEXT,
    "qr" BOOLEAN NOT NULL DEFAULT true,
    "nfc" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    CONSTRAINT "Tag_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Tag_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ApiToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    CONSTRAINT "ApiToken_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Webhook" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "name" TEXT,
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "events" TEXT NOT NULL,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    "lastDeliveredAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "disabledAt" DATETIME,
    CONSTRAINT "Webhook_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "webhookId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" DATETIME,
    "failedAt" DATETIME,
    "responseStatus" INTEGER,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebhookDelivery_webhookId_fkey" FOREIGN KEY ("webhookId") REFERENCES "Webhook" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PushSub" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "memberId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PushSub_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "memberId" TEXT,
    "deviceId" TEXT,
    "colonyId" TEXT,
    "data" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Activity_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SystemState" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "Member_groupId_idx" ON "Member"("groupId");

-- CreateIndex
CREATE INDEX "Site_groupId_idx" ON "Site"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteStage_siteId_stage_key" ON "SiteStage"("siteId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "SiteReminder_siteId_day_key" ON "SiteReminder"("siteId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "Weather_cell_kind_key" ON "Weather"("cell", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "HiveType_groupId_key_key" ON "HiveType"("groupId", "key");

-- CreateIndex
CREATE INDEX "Colony_groupId_idx" ON "Colony"("groupId");

-- CreateIndex
CREATE INDEX "Colony_siteId_idx" ON "Colony"("siteId");

-- CreateIndex
CREATE INDEX "Queen_groupId_idx" ON "Queen"("groupId");

-- CreateIndex
CREATE INDEX "Queen_motherId_idx" ON "Queen"("motherId");

-- CreateIndex
CREATE UNIQUE INDEX "QueenReign_openQueenKey_key" ON "QueenReign"("openQueenKey");

-- CreateIndex
CREATE UNIQUE INDEX "QueenReign_openColonyKey_key" ON "QueenReign"("openColonyKey");

-- CreateIndex
CREATE INDEX "QueenReign_queenId_idx" ON "QueenReign"("queenId");

-- CreateIndex
CREATE INDEX "QueenReign_colonyId_idx" ON "QueenReign"("colonyId");

-- CreateIndex
CREATE INDEX "Asset_groupId_code_idx" ON "Asset"("groupId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Placement_openKey_key" ON "Placement"("openKey");

-- CreateIndex
CREATE INDEX "Placement_assetId_fromAt_idx" ON "Placement"("assetId", "fromAt");

-- CreateIndex
CREATE INDEX "Placement_colonyId_toAt_idx" ON "Placement"("colonyId", "toAt");

-- CreateIndex
CREATE INDEX "ExcluderPlacement_colonyId_toAt_idx" ON "ExcluderPlacement"("colonyId", "toAt");

-- CreateIndex
CREATE UNIQUE INDEX "HiveEvent_clientId_key" ON "HiveEvent"("clientId");

-- CreateIndex
CREATE INDEX "HiveEvent_groupId_at_idx" ON "HiveEvent"("groupId", "at");

-- CreateIndex
CREATE INDEX "HiveEvent_colonyId_at_idx" ON "HiveEvent"("colonyId", "at");

-- CreateIndex
CREATE INDEX "HiveEvent_assetId_at_idx" ON "HiveEvent"("assetId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Section_groupId_key_key" ON "Section"("groupId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "Question_groupId_key_key" ON "Question"("groupId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "Inspection_clientId_key" ON "Inspection"("clientId");

-- CreateIndex
CREATE INDEX "Inspection_colonyId_inspectedAt_idx" ON "Inspection"("colonyId", "inspectedAt");

-- CreateIndex
CREATE INDEX "Answer_questionId_idx" ON "Answer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "Answer_inspectionId_questionId_key" ON "Answer"("inspectionId", "questionId");

-- CreateIndex
CREATE INDEX "Treatment_colonyId_idx" ON "Treatment"("colonyId");

-- CreateIndex
CREATE UNIQUE INDEX "Photo_clientId_key" ON "Photo"("clientId");

-- CreateIndex
CREATE INDEX "Photo_groupId_idx" ON "Photo"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "Sensor_colonyId_metric_key" ON "Sensor"("colonyId", "metric");

-- CreateIndex
CREATE UNIQUE INDEX "Reading_sensorId_at_key" ON "Reading"("sensorId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_token_key" ON "Tag"("token");

-- CreateIndex
CREATE INDEX "Tag_groupId_idx" ON "Tag"("groupId");

-- CreateIndex
CREATE INDEX "Tag_assetId_idx" ON "Tag"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ApiToken_hash_key" ON "ApiToken"("hash");

-- CreateIndex
CREATE INDEX "ApiToken_groupId_idx" ON "ApiToken"("groupId");

-- CreateIndex
CREATE INDEX "Webhook_groupId_idx" ON "Webhook"("groupId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_deliveredAt_failedAt_nextAttemptAt_idx" ON "WebhookDelivery"("deliveredAt", "failedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_webhookId_createdAt_idx" ON "WebhookDelivery"("webhookId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PushSub_endpoint_key" ON "PushSub"("endpoint");

-- CreateIndex
CREATE INDEX "PushSub_memberId_idx" ON "PushSub"("memberId");

-- CreateIndex
CREATE INDEX "PushSub_deviceId_idx" ON "PushSub"("deviceId");

-- CreateIndex
CREATE INDEX "Activity_groupId_createdAt_idx" ON "Activity"("groupId", "createdAt");
