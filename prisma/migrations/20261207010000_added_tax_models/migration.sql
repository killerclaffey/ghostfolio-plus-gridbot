-- CreateEnum
CREATE TYPE "TaxAssetKind" AS ENUM ('CRYPTO', 'FUND', 'SECURITY');

-- CreateEnum
CREATE TYPE "TaxLotSource" AS ENUM ('AIRDROP', 'GRID_FILL_BUY', 'MINING', 'OPENING_BALANCE', 'ORDER_BUY', 'STAKING_REWARD', 'TRANSFER_IN', 'WASH_REPLACEMENT');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "isRetirement" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "taxAccountKind" TEXT;

-- CreateTable
CREATE TABLE "TaxCarryforward" (
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" TEXT NOT NULL,
    "longTermLoss" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shortTermLoss" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxYear" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxCarryforward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxComputationRun" (
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "elections" JSONB,
    "id" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "summary" JSONB,
    "taxYear" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxComputationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxDisposition" (
    "accountId" TEXT,
    "adjustmentAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adjustmentCode" TEXT,
    "assetKey" TEXT NOT NULL,
    "assetKind" "TaxAssetKind" NOT NULL,
    "basis" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disposedAt" TIMESTAMP(3) NOT NULL,
    "form8949Category" TEXT NOT NULL,
    "gainLoss" DOUBLE PRECISION NOT NULL,
    "id" TEXT NOT NULL,
    "isLongTerm" BOOLEAN NOT NULL,
    "proceeds" DOUBLE PRECISION NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "runId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRefId" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxDisposition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxDispositionFragment" (
    "basisUsed" DOUBLE PRECISION NOT NULL,
    "dispositionId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "isLongTerm" BOOLEAN NOT NULL,
    "lotId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "washDisallowed" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "TaxDispositionFragment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxIncomeEvent" (
    "accountId" TEXT,
    "assetKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fmvPerUnit" DOUBLE PRECISION,
    "fmvTotal" DOUBLE PRECISION,
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "lotId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "sourceRefId" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxIncomeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxLot" (
    "accountId" TEXT,
    "acquiredAt" TIMESTAMP(3) NOT NULL,
    "assetKey" TEXT NOT NULL,
    "assetKind" "TaxAssetKind" NOT NULL,
    "basisReportedToIrs" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "holdingPeriodAdjustedAt" TIMESTAMP(3),
    "id" TEXT NOT NULL,
    "quantityOpen" DOUBLE PRECISION NOT NULL,
    "quantityTotal" DOUBLE PRECISION NOT NULL,
    "source" "TaxLotSource" NOT NULL,
    "sourceRefId" TEXT,
    "symbolProfileId" TEXT,
    "totalBasis" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxWashSaleAdjustment" (
    "basisAddedToReplacement" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disallowedAmount" DOUBLE PRECISION NOT NULL,
    "dispositionId" TEXT NOT NULL,
    "fragmentId" TEXT NOT NULL,
    "holdingPeriodTackedDays" INTEGER NOT NULL DEFAULT 0,
    "id" TEXT NOT NULL,
    "isPermanentLoss" BOOLEAN NOT NULL DEFAULT false,
    "replacementAccountIsRetirement" BOOLEAN NOT NULL DEFAULT false,
    "replacementLotId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TaxWashSaleAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaxCarryforward_userId_idx" ON "TaxCarryforward"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxCarryforward_userId_taxYear_key" ON "TaxCarryforward"("userId", "taxYear");

-- CreateIndex
CREATE INDEX "TaxComputationRun_userId_taxYear_idx" ON "TaxComputationRun"("userId", "taxYear");

-- CreateIndex
CREATE INDEX "TaxDisposition_userId_disposedAt_idx" ON "TaxDisposition"("userId", "disposedAt");

-- CreateIndex
CREATE INDEX "TaxDisposition_runId_idx" ON "TaxDisposition"("runId");

-- CreateIndex
CREATE INDEX "TaxDispositionFragment_dispositionId_idx" ON "TaxDispositionFragment"("dispositionId");

-- CreateIndex
CREATE INDEX "TaxDispositionFragment_lotId_idx" ON "TaxDispositionFragment"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "TaxIncomeEvent_lotId_key" ON "TaxIncomeEvent"("lotId");

-- CreateIndex
CREATE INDEX "TaxIncomeEvent_userId_occurredAt_idx" ON "TaxIncomeEvent"("userId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "TaxIncomeEvent_userId_sourceRefId_key" ON "TaxIncomeEvent"("userId", "sourceRefId");

-- CreateIndex
CREATE INDEX "TaxLot_userId_assetKey_acquiredAt_idx" ON "TaxLot"("userId", "assetKey", "acquiredAt");

-- CreateIndex
CREATE INDEX "TaxLot_userId_accountId_idx" ON "TaxLot"("userId", "accountId");

-- CreateIndex
CREATE INDEX "TaxWashSaleAdjustment_userId_idx" ON "TaxWashSaleAdjustment"("userId");

-- CreateIndex
CREATE INDEX "TaxWashSaleAdjustment_dispositionId_idx" ON "TaxWashSaleAdjustment"("dispositionId");

-- AddForeignKey
ALTER TABLE "TaxCarryforward" ADD CONSTRAINT "TaxCarryforward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxComputationRun" ADD CONSTRAINT "TaxComputationRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDisposition" ADD CONSTRAINT "TaxDisposition_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TaxComputationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDisposition" ADD CONSTRAINT "TaxDisposition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDispositionFragment" ADD CONSTRAINT "TaxDispositionFragment_dispositionId_fkey" FOREIGN KEY ("dispositionId") REFERENCES "TaxDisposition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxDispositionFragment" ADD CONSTRAINT "TaxDispositionFragment_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "TaxLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxIncomeEvent" ADD CONSTRAINT "TaxIncomeEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxLot" ADD CONSTRAINT "TaxLot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxWashSaleAdjustment" ADD CONSTRAINT "TaxWashSaleAdjustment_dispositionId_fkey" FOREIGN KEY ("dispositionId") REFERENCES "TaxDisposition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxWashSaleAdjustment" ADD CONSTRAINT "TaxWashSaleAdjustment_fragmentId_fkey" FOREIGN KEY ("fragmentId") REFERENCES "TaxDispositionFragment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxWashSaleAdjustment" ADD CONSTRAINT "TaxWashSaleAdjustment_replacementLotId_fkey" FOREIGN KEY ("replacementLotId") REFERENCES "TaxLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxWashSaleAdjustment" ADD CONSTRAINT "TaxWashSaleAdjustment_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TaxComputationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxWashSaleAdjustment" ADD CONSTRAINT "TaxWashSaleAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

