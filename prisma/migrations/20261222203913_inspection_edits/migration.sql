-- CreateTable
CREATE TABLE "InspectionEdit" (
    "clientId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InspectionEdit_pkey" PRIMARY KEY ("clientId")
);

-- CreateIndex
CREATE INDEX "InspectionEdit_inspectionId_idx" ON "InspectionEdit"("inspectionId");

-- AddForeignKey
ALTER TABLE "InspectionEdit" ADD CONSTRAINT "InspectionEdit_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
