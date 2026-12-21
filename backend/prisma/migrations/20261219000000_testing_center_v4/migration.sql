-- API Monitor v4.0 Testing Center (additive; no existing tables changed)
CREATE TYPE "TestRunStatus" AS ENUM ('PENDING','RUNNING','PASSED','FAILED','CANCELLED');
CREATE TYPE "TestStepStatus" AS ENUM ('PENDING','RUNNING','PASSED','FAILED','SKIPPED','CANCELLED');
CREATE TABLE "test_collections" (
 "id" UUID NOT NULL, "user_id" UUID NOT NULL,
 "name" VARCHAR(120) NOT NULL, "description" VARCHAR(500) NOT NULL DEFAULT '',
 "stop_on_failure" BOOLEAN NOT NULL DEFAULT false,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "test_collections_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "test_collection_steps" (
 "id" UUID NOT NULL, "collection_id" UUID NOT NULL,
 "request_id" UUID NOT NULL, "position" INTEGER NOT NULL,
 CONSTRAINT "test_collection_steps_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "test_runs" (
 "id" UUID NOT NULL, "collection_id" UUID NOT NULL,
 "user_id" UUID NOT NULL, "status" "TestRunStatus" NOT NULL DEFAULT 'PENDING',
 "stop_on_failure" BOOLEAN NOT NULL DEFAULT false,
 "cancel_requested" BOOLEAN NOT NULL DEFAULT false, "active_run_user_id" UUID,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "started_at" TIMESTAMPTZ(3), "finished_at" TIMESTAMPTZ(3),
 CONSTRAINT "test_runs_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "test_run_steps" (
 "id" UUID NOT NULL, "run_id" UUID NOT NULL,
 "position" INTEGER NOT NULL, "request_id" UUID NOT NULL, "request_updated_at" TIMESTAMPTZ(3) NOT NULL, "name" VARCHAR(150) NOT NULL,
 "method" "HttpMethod" NOT NULL, "status" "TestStepStatus" NOT NULL DEFAULT 'PENDING',
 "http_status" INTEGER, "response_time_ms" INTEGER, "execution_id" UUID,
 "error_code" VARCHAR(80), "assertions" JSONB,
 "started_at" TIMESTAMPTZ(3), "finished_at" TIMESTAMPTZ(3),
 CONSTRAINT "test_run_steps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "test_collection_steps_collection_id_position_key" ON "test_collection_steps"("collection_id","position");
CREATE INDEX "test_collections_user_id_updated_at_idx" ON "test_collections"("user_id","updated_at");
CREATE UNIQUE INDEX "test_runs_one_active_per_user" ON "test_runs"("active_run_user_id");
CREATE INDEX "test_runs_user_id_status_idx" ON "test_runs"("user_id","status");
CREATE INDEX "test_runs_collection_id_created_at_idx" ON "test_runs"("collection_id","created_at");
CREATE UNIQUE INDEX "test_run_steps_run_id_position_key" ON "test_run_steps"("run_id","position");
ALTER TABLE "test_collections" ADD CONSTRAINT "test_collections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "test_collection_steps" ADD CONSTRAINT "test_collection_steps_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "test_collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "test_collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "test_run_steps" ADD CONSTRAINT "test_run_steps_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "test_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
