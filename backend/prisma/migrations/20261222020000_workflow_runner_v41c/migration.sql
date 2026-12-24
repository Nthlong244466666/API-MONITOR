-- v4.1-C additive migration. Existing collections/runs keep their v4.1-B behavior.
ALTER TABLE "test_collection_steps" ADD COLUMN "workflow_policy" JSONB;
ALTER TABLE "test_run_steps"
  ADD COLUMN "workflow_policy" JSONB,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "retry_log" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "skip_reason" VARCHAR(40);
