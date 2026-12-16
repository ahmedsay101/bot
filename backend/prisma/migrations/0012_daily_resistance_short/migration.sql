-- Daily Resistance SHORT strategy tables (isolated from grid traders).
-- Permanent exclusion records must never be dropped by RESET_DB_ON_START.

CREATE TABLE IF NOT EXISTS "DrsStrategyState" (
  "id" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'STOPPED',
  "lastScanAt" TIMESTAMP(3),
  "lastReconcileAt" TIMESTAMP(3),
  "errorMessage" TEXT,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DrsStrategyState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DrsTopGainer" (
  "id" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "rank" INTEGER NOT NULL,
  "priceChangePercent" TEXT NOT NULL,
  "lastPrice" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DrsTopGainer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DrsTopGainer_symbol_key" ON "DrsTopGainer"("symbol");
CREATE INDEX IF NOT EXISTS "DrsTopGainer_rank_idx" ON "DrsTopGainer"("rank");

CREATE TABLE IF NOT EXISTS "DrsResistanceLevel" (
  "id" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "timeframe" TEXT NOT NULL DEFAULT '1d',
  "zoneLower" TEXT NOT NULL,
  "zoneUpper" TEXT NOT NULL,
  "representativePrice" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "scoreBreakdownJson" TEXT NOT NULL DEFAULT '{}',
  "touchCount" INTEGER NOT NULL,
  "independentTouches" INTEGER NOT NULL,
  "touchesJson" TEXT NOT NULL DEFAULT '[]',
  "firstDetectedAt" TIMESTAMP(3) NOT NULL,
  "lastTouchAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL,
  "permanentlyExcluded" BOOLEAN NOT NULL DEFAULT false,
  "currentPrice" TEXT NOT NULL,
  "distancePct" TEXT NOT NULL,
  "algorithmVersion" TEXT NOT NULL,
  "detectedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DrsResistanceLevel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DrsResistanceLevel_symbol_fingerprint_key" ON "DrsResistanceLevel"("symbol", "fingerprint");
CREATE INDEX IF NOT EXISTS "DrsResistanceLevel_symbol_idx" ON "DrsResistanceLevel"("symbol");
CREATE INDEX IF NOT EXISTS "DrsResistanceLevel_status_idx" ON "DrsResistanceLevel"("status");

CREATE TABLE IF NOT EXISTS "DrsPotentialPosition" (
  "id" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "gainerRank" INTEGER NOT NULL,
  "priceChangePercent" TEXT NOT NULL,
  "resistanceId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "zoneLower" TEXT NOT NULL,
  "zoneUpper" TEXT NOT NULL,
  "qualityScore" INTEGER NOT NULL,
  "entryPrice" TEXT NOT NULL,
  "currentPrice" TEXT NOT NULL,
  "distanceAbs" TEXT NOT NULL,
  "distancePct" TEXT NOT NULL,
  "plannedQuantity" TEXT NOT NULL,
  "plannedNotional" TEXT NOT NULL,
  "estimatedMargin" TEXT NOT NULL,
  "takeProfitPrice" TEXT NOT NULL,
  "stopLossPrice" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "rejectReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DrsPotentialPosition_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "DrsPotentialPosition_symbol_idx" ON "DrsPotentialPosition"("symbol");
CREATE INDEX IF NOT EXISTS "DrsPotentialPosition_status_idx" ON "DrsPotentialPosition"("status");
CREATE INDEX IF NOT EXISTS "DrsPotentialPosition_fingerprint_idx" ON "DrsPotentialPosition"("fingerprint");

CREATE TABLE IF NOT EXISTS "DrsPosition" (
  "id" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "resistanceId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "clientOrderId" TEXT NOT NULL,
  "exchangeOrderId" TEXT,
  "entryPrice" TEXT NOT NULL,
  "avgEntryPrice" TEXT,
  "quantity" TEXT NOT NULL,
  "filledQuantity" TEXT NOT NULL DEFAULT '0',
  "leverage" INTEGER NOT NULL,
  "notional" TEXT NOT NULL,
  "margin" TEXT NOT NULL,
  "takeProfitPrice" TEXT NOT NULL,
  "stopLossPrice" TEXT NOT NULL,
  "tpClientOrderId" TEXT,
  "slClientOrderId" TEXT,
  "tpExchangeOrderId" TEXT,
  "slExchangeOrderId" TEXT,
  "tpStatus" TEXT,
  "slStatus" TEXT,
  "realizedPnl" TEXT NOT NULL DEFAULT '0',
  "unrealizedPnl" TEXT NOT NULL DEFAULT '0',
  "fees" TEXT NOT NULL DEFAULT '0',
  "funding" TEXT NOT NULL DEFAULT '0',
  "outcome" TEXT,
  "unprotected" BOOLEAN NOT NULL DEFAULT false,
  "errorMessage" TEXT,
  "openedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DrsPosition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DrsPosition_clientOrderId_key" ON "DrsPosition"("clientOrderId");
CREATE INDEX IF NOT EXISTS "DrsPosition_symbol_idx" ON "DrsPosition"("symbol");
CREATE INDEX IF NOT EXISTS "DrsPosition_status_idx" ON "DrsPosition"("status");
CREATE INDEX IF NOT EXISTS "DrsPosition_fingerprint_idx" ON "DrsPosition"("fingerprint");

CREATE TABLE IF NOT EXISTS "DrsOrder" (
  "id" TEXT NOT NULL,
  "positionId" TEXT NOT NULL,
  "clientOrderId" TEXT NOT NULL,
  "exchangeOrderId" TEXT,
  "symbol" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "positionSide" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "quantity" TEXT NOT NULL,
  "price" TEXT,
  "stopPrice" TEXT,
  "filledQuantity" TEXT NOT NULL DEFAULT '0',
  "avgFillPrice" TEXT,
  "status" TEXT NOT NULL,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "filledAt" TIMESTAMP(3),
  CONSTRAINT "DrsOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DrsOrder_clientOrderId_key" ON "DrsOrder"("clientOrderId");
CREATE INDEX IF NOT EXISTS "DrsOrder_positionId_idx" ON "DrsOrder"("positionId");
CREATE INDEX IF NOT EXISTS "DrsOrder_symbol_idx" ON "DrsOrder"("symbol");
CREATE INDEX IF NOT EXISTS "DrsOrder_status_idx" ON "DrsOrder"("status");
ALTER TABLE "DrsOrder" ADD CONSTRAINT "DrsOrder_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "DrsPosition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "DrsExclusion" (
  "id" TEXT NOT NULL,
  "resistanceId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "symbol" TEXT NOT NULL,
  "zoneLower" TEXT NOT NULL,
  "zoneUpper" TEXT NOT NULL,
  "representativePrice" TEXT NOT NULL,
  "positionId" TEXT,
  "entryOrderId" TEXT,
  "stopLossOrderId" TEXT,
  "stopLossExecPrice" TEXT,
  "stopLossExecutedAt" TIMESTAMP(3),
  "closedQuantity" TEXT,
  "realizedPnl" TEXT,
  "reason" TEXT NOT NULL DEFAULT 'BROKEN_RESISTANCE_STOP_LOSS',
  "permanent" BOOLEAN NOT NULL DEFAULT true,
  "algorithmVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DrsExclusion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DrsExclusion_symbol_fingerprint_key" ON "DrsExclusion"("symbol", "fingerprint");
CREATE INDEX IF NOT EXISTS "DrsExclusion_symbol_idx" ON "DrsExclusion"("symbol");
CREATE INDEX IF NOT EXISTS "DrsExclusion_fingerprint_idx" ON "DrsExclusion"("fingerprint");

CREATE TABLE IF NOT EXISTS "DrsEngineLock" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DrsEngineLock_pkey" PRIMARY KEY ("id")
);
INSERT INTO "DrsEngineLock" ("id", "version", "updatedAt")
VALUES ('drs_lock', 0, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
