-- CreateTable
CREATE TABLE "InspectionEdit" (
    "clientId" TEXT NOT NULL PRIMARY KEY,
    "inspectionId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InspectionEdit_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "InspectionEdit_inspectionId_idx" ON "InspectionEdit"("inspectionId");
