-- Request catalog organization metadata. Existing rows remain intact.
ALTER TABLE "api_requests" ADD COLUMN "is_favorite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "api_requests" ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "api_requests_project_id_is_favorite_idx" ON "api_requests"("project_id", "is_favorite");
