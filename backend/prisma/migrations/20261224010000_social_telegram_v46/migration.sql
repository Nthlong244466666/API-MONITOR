BEGIN;
ALTER TABLE "users" ADD COLUMN "password_login_enabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "social_accounts" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "provider" VARCHAR(20) NOT NULL,
  "provider_subject" VARCHAR(255) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "social_accounts_provider_subject_key" UNIQUE ("provider", "provider_subject"),
  CONSTRAINT "social_accounts_user_id_provider_key" UNIQUE ("user_id", "provider")
);
CREATE INDEX "social_accounts_user_id_idx" ON "social_accounts"("user_id");

CREATE TABLE "social_oauth_attempts" (
  "state_hash" VARCHAR(64) PRIMARY KEY,
  "provider" VARCHAR(20) NOT NULL,
  "mode" VARCHAR(12) NOT NULL,
  "user_id" UUID REFERENCES "users"("id") ON DELETE CASCADE,
  "code_verifier" VARCHAR(128) NOT NULL,
  "nonce" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "social_oauth_attempts_expires_at_idx" ON "social_oauth_attempts"("expires_at");

CREATE TABLE "telegram_connections" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "chat_id" VARCHAR(32) NOT NULL UNIQUE,
  "telegram_user_id" VARCHAR(32) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "notify_opened" BOOLEAN NOT NULL DEFAULT true,
  "notify_resolved" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "telegram_link_challenges" (
  "code_hash" VARCHAR(64) PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "telegram_link_challenges_expires_at_idx" ON "telegram_link_challenges"("expires_at");

CREATE TABLE "telegram_deliveries" (
  "id" UUID PRIMARY KEY,
  "notification_id" UUID NOT NULL REFERENCES "notifications"("id") ON DELETE CASCADE,
  "connection_id" UUID NOT NULL REFERENCES "telegram_connections"("id") ON DELETE CASCADE,
  "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_at" TIMESTAMPTZ(3),
  "last_error" VARCHAR(50),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "telegram_deliveries_notification_connection_key" UNIQUE ("notification_id", "connection_id")
);
CREATE INDEX "telegram_deliveries_status_next_attempt_at_idx" ON "telegram_deliveries"("status", "next_attempt_at");

CREATE TABLE "telegram_bot_cursors" (
  "id" INTEGER PRIMARY KEY,
  "offset" BIGINT NOT NULL DEFAULT 0
);
INSERT INTO "telegram_bot_cursors" ("id","offset") VALUES (1,0);
COMMIT;
