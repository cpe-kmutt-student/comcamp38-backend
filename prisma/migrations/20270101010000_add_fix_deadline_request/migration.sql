-- CreateEnum
CREATE TYPE "FixRequestType" AS ENUM ('extend', 'fix');

-- CreateEnum
CREATE TYPE "FixRequestStatus" AS ENUM ('pending', 'approved', 'denied');

-- AlterTable
ALTER TABLE "application" ADD COLUMN "fixDeadlineAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "camp_settings" ADD COLUMN "fixDays" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "fix_request" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "type" "FixRequestType" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "FixRequestStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,

    CONSTRAINT "fix_request_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "fix_request" ADD CONSTRAINT "fix_request_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fix_request" ADD CONSTRAINT "fix_request_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
