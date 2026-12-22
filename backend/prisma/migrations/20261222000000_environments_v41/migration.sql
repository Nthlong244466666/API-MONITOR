-- API Monitor v4.1-A: Environments and encrypted variables
CREATE TABLE "api_environments" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "description" VARCHAR(300) NOT NULL DEFAULT '',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "api_environments_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "api_environment_variables" (
  "id" UUID NOT NULL,
  "environment_id" UUID NOT NULL,
  "name" VARCHAR(64) NOT NULL,
  "encrypted_value" TEXT NOT NULL,
  "is_secret" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "api_environment_variables_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "api_environments_user_id_name_key" ON "api_environments"("user_id", "name");
CREATE INDEX "api_environments_user_id_idx" ON "api_environments"("user_id");
CREATE UNIQUE INDEX "api_environment_variables_environment_id_name_key" ON "api_environment_variables"("environment_id", "name");
CREATE INDEX "api_environment_variables_environment_id_idx" ON "api_environment_variables"("environment_id");
ALTER TABLE "api_environments" ADD CONSTRAINT "api_environments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "api_environment_variables" ADD CONSTRAINT "api_environment_variables_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "api_environments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
