-- Additive v4.1-B: snapshots only. Do not persist resolved variables or response bodies.
ALTER TABLE "test_collection_steps" ADD COLUMN "extract_rules" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "test_run_steps" ADD COLUMN "extract_rules" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "test_runs" ADD COLUMN "environment_id" UUID;
ALTER TABLE "test_collection_steps" ADD COLUMN "url_template" VARCHAR(2048);
ALTER TABLE "test_run_steps" ADD COLUMN "url_template" VARCHAR(2048);
