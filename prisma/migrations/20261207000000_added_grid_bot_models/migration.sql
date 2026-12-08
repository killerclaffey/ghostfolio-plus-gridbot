-- CreateEnum
CREATE TYPE "GridBotSpacing" AS ENUM ('ARITHMETIC', 'GEOMETRIC');

-- CreateTable
CREATE TABLE "GridBot" (
    "accountId" TEXT,
    "baseSymbol" TEXT NOT NULL,
    "cashInvested" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "feePerSidePct" DOUBLE PRECISION NOT NULL DEFAULT 0.1,
    "gridCount" INTEGER NOT NULL DEFAULT 20,
    "id" TEXT NOT NULL,
    "lowerPrice" DOUBLE PRECISION NOT NULL,
    "name" TEXT NOT NULL,
    "pair" TEXT NOT NULL,
    "profitReleased" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quoteSymbol" TEXT NOT NULL DEFAULT 'USDT',
    "reinvestedProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "releaseProfit" BOOLEAN NOT NULL DEFAULT false,
    "spacing" "GridBotSpacing" NOT NULL DEFAULT 'GEOMETRIC',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT,
    "symbolProfileId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "upperPrice" DOUBLE PRECISION NOT NULL,
    "userId" TEXT NOT NULL,
    "watchTriggerDown" DOUBLE PRECISION,

    CONSTRAINT "GridBot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GridBotSnapshot" (
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cumulativeGridProfit" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "equityValue" DOUBLE PRECISION,
    "gridBotId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "notes" TEXT,
    "totalArbitrages" INTEGER NOT NULL,
    "truePnl" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "GridBotSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GridBotTradeFill" (
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dedupeKey" TEXT NOT NULL,
    "fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "feeAsset" TEXT,
    "gridBotId" TEXT,
    "id" TEXT NOT NULL,
    "pair" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "side" TEXT NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "tradeType" TEXT,
    "tradedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "GridBotTradeFill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GridBot_userId_idx" ON "GridBot"("userId");

-- CreateIndex
CREATE INDEX "GridBotSnapshot_userId_idx" ON "GridBotSnapshot"("userId");

-- CreateIndex
CREATE INDEX "GridBotSnapshot_gridBotId_date_idx" ON "GridBotSnapshot"("gridBotId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "GridBotSnapshot_gridBotId_date_key" ON "GridBotSnapshot"("gridBotId", "date");

-- CreateIndex
CREATE INDEX "GridBotTradeFill_userId_tradedAt_idx" ON "GridBotTradeFill"("userId", "tradedAt");

-- CreateIndex
CREATE INDEX "GridBotTradeFill_gridBotId_idx" ON "GridBotTradeFill"("gridBotId");

-- CreateIndex
CREATE UNIQUE INDEX "GridBotTradeFill_userId_dedupeKey_key" ON "GridBotTradeFill"("userId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "GridBot" ADD CONSTRAINT "GridBot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridBotSnapshot" ADD CONSTRAINT "GridBotSnapshot_gridBotId_fkey" FOREIGN KEY ("gridBotId") REFERENCES "GridBot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GridBotTradeFill" ADD CONSTRAINT "GridBotTradeFill_gridBotId_fkey" FOREIGN KEY ("gridBotId") REFERENCES "GridBot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

