-- API Monitor v4.4: additive storage; never store raw API response bodies.
CREATE TABLE "api_contracts" (
 "id" UUID PRIMARY KEY,
 "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
 "project_id" UUID NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
 "name" VARCHAR(120) NOT NULL,
 "version" VARCHAR(40) NOT NULL,
 "definition" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "api_contracts_user_id_project_id_idx" ON "api_contracts"("user_id","project_id");
CREATE TABLE "api_contract_bindings" (
 "id" UUID PRIMARY KEY,
 "contract_id" UUID NOT NULL REFERENCES "api_contracts"("id") ON DELETE CASCADE,
 "request_id" UUID NOT NULL REFERENCES "api_requests"("id") ON DELETE CASCADE,
 "is_enabled" BOOLEAN NOT NULL DEFAULT TRUE,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "api_contract_bindings_request_id_key" UNIQUE("request_id")
);
CREATE INDEX "api_contract_bindings_contract_id_idx" ON "api_contract_bindings"("contract_id");
CREATE TABLE "api_contract_checks" (
 "id" UUID PRIMARY KEY,
 "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
 "contract_id" UUID NOT NULL REFERENCES "api_contracts"("id") ON DELETE CASCADE,
 "request_id" UUID NOT NULL REFERENCES "api_requests"("id") ON DELETE CASCADE,
 "execution_id" UUID REFERENCES "request_executions"("id") ON DELETE SET NULL,
 "passed" BOOLEAN NOT NULL,
 "http_status" INTEGER,
 "issue_count" INTEGER NOT NULL,
 "issues" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "api_contract_checks_user_id_created_at_idx" ON "api_contract_checks"("user_id","created_at");
CREATE INDEX "api_contract_checks_request_id_created_at_idx" ON "api_contract_checks"("request_id","created_at");
