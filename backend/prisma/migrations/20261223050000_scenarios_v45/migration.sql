BEGIN;
-- API_MONITOR_V45_SCENARIOS: additive migration, no drops of existing data.
ALTER TABLE "test_runs" ADD COLUMN "iteration_data_ciphertext" TEXT;
CREATE TABLE "test_scenarios" (
 "id" UUID PRIMARY KEY,
 "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "project_id" UUID NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "collection_id" UUID NOT NULL UNIQUE REFERENCES "test_collections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "name" VARCHAR(120) NOT NULL,
 "description" VARCHAR(500) NOT NULL DEFAULT '',
 "steps_meta" JSONB NOT NULL,
 "dataset_cipher" TEXT NOT NULL,
 "row_count" INTEGER NOT NULL,
 "baseline_id" UUID,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "test_scenarios_user_id_project_id_idx" ON "test_scenarios"("user_id","project_id");
CREATE TABLE "test_scenario_runs" (
 "id" UUID PRIMARY KEY,
 "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "scenario_id" UUID NOT NULL REFERENCES "test_scenarios"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "environment_id" UUID,
 "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
 "active_user_id" UUID CONSTRAINT "scenario_runs_one_active_per_user" UNIQUE,
 "row_count" INTEGER NOT NULL,
 "iteration_count" INTEGER NOT NULL DEFAULT 0,
 "dataset_cipher" TEXT,
 "dataset_signature" VARCHAR(64) NOT NULL,
 "definition_signature" VARCHAR(64) NOT NULL,
 "snapshot" JSONB,
 "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "finished_at" TIMESTAMPTZ(3)
);
CREATE INDEX "test_scenario_runs_scenario_id_created_at_idx" ON "test_scenario_runs"("scenario_id","created_at");
CREATE INDEX "test_scenario_runs_status_created_at_idx" ON "test_scenario_runs"("status","created_at");
CREATE TABLE "test_scenario_iterations" (
 "id" UUID PRIMARY KEY,
 "scenario_run_id" UUID NOT NULL REFERENCES "test_scenario_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "row_index" INTEGER NOT NULL,
 "test_run_id" UUID UNIQUE REFERENCES "test_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE,
 "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
 "error_code" VARCHAR(80),
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "test_scenario_iterations_scenario_run_id_row_index_key" UNIQUE ("scenario_run_id","row_index")
);
COMMIT;
