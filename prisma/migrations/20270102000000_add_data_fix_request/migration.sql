-- AlterEnum
ALTER TYPE "FixRequestType" ADD VALUE 'data';

-- AlterTable
ALTER TABLE "application" ADD COLUMN "fixEditAllowed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "application" ADD COLUMN "infoEditAllowed" BOOLEAN NOT NULL DEFAULT false;
