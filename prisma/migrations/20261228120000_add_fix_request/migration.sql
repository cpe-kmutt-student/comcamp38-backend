-- AlterEnum
ALTER TYPE "ReviewStatus" ADD VALUE 'fixed';

-- AlterEnum
ALTER TYPE "EmailType" ADD VALUE 'fix_requested';

-- AlterTable
ALTER TABLE "application" ADD COLUMN     "fixMessage" TEXT,
ADD COLUMN     "fixRequestedAt" TIMESTAMP(3),
ADD COLUMN     "fixSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "application_file" ADD COLUMN     "fixedAt" TIMESTAMP(3),
ADD COLUMN     "needsFix" BOOLEAN NOT NULL DEFAULT false;
