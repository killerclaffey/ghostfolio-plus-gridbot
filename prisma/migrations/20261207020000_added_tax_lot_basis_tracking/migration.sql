-- AlterTable
ALTER TABLE "TaxLot" ADD COLUMN     "holdingPeriodTackedDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "originalBasis" DOUBLE PRECISION;
