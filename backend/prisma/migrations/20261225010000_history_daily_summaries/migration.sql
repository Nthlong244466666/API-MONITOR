-- DEBT-06: Daily metadata rollups. No raw URLs, request bodies, headers or secrets.
-- Migration creates empty summary tables. It does not delete or aggregate existing rows.
CREATE TABLE "monitor_check_daily_summaries" (
  "monitor_id" UUID NOT NULL,
  "day" DATE NOT NULL,
  "total_checks" INTEGER NOT NULL DEFAULT 0,
  "passed_checks" INTEGER NOT NULL DEFAULT 0,
  "latency_count" INTEGER NOT NULL DEFAULT 0,
  "latency_sum_ms" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "monitor_check_daily_summaries_pkey" PRIMARY KEY ("monitor_id", "day"),
  CONSTRAINT "monitor_check_daily_summaries_monitor_id_fkey"
    FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "request_execution_daily_summaries" (
  "request_id" UUID NOT NULL,
  "day" DATE NOT NULL,
  "total_executions" INTEGER NOT NULL DEFAULT 0,
  "passed_executions" INTEGER NOT NULL DEFAULT 0,
  "latency_count" INTEGER NOT NULL DEFAULT 0,
  "latency_sum_ms" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "request_execution_daily_summaries_pkey" PRIMARY KEY ("request_id", "day"),
  CONSTRAINT "request_execution_daily_summaries_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "api_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "monitor_checks_checked_at_idx" ON "monitor_checks"("checked_at");
CREATE INDEX "request_executions_executed_at_idx" ON "request_executions"("executed_at");
