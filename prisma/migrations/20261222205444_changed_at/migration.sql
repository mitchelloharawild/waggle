-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "changedAt" JSONB;

-- AlterTable
ALTER TABLE "Colony" ADD COLUMN     "changedAt" JSONB;

-- AlterTable
ALTER TABLE "Queen" ADD COLUMN     "changedAt" JSONB;
