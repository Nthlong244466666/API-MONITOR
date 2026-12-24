-- API Monitor v4.2 Mock Server; additive migration, does not change legacy tables.
BEGIN;
CREATE TABLE "mock_servers" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(500) NOT NULL DEFAULT '',
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "scenario_state" VARCHAR(40) NOT NULL DEFAULT 'START',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mock_servers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mock_servers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "mock_servers_user_id_updated_at_idx" ON "mock_servers"("user_id","updated_at");

CREATE TABLE "mock_endpoints" (
  "id" UUID NOT NULL,
  "server_id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "method" "HttpMethod" NOT NULL,
  "path_pattern" VARCHAR(160) NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "match_rules" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "require_state" VARCHAR(40),
  "set_state" VARCHAR(40),
  "status_code" INTEGER NOT NULL DEFAULT 200,
  "response_headers" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "response_body" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "delay_ms" INTEGER NOT NULL DEFAULT 0,
  "fault" VARCHAR(20),
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mock_endpoints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mock_endpoints_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "mock_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "mock_endpoints_server_id_priority_idx" ON "mock_endpoints"("server_id", "priority");

CREATE TABLE "mock_request_logs" (
  "id" UUID NOT NULL,
  "server_id" UUID NOT NULL,
  "method" "HttpMethod" NOT NULL,
  "route_label" VARCHAR(160) NOT NULL,
  "matched" BOOLEAN NOT NULL,
  "http_status" INTEGER,
  "response_time_ms" INTEGER,
  "error_code" VARCHAR(60),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mock_request_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mock_request_logs_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "mock_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "mock_request_logs_server_id_created_at_idx" ON "mock_request_logs"("server_id", "created_at");

COMMIT;
