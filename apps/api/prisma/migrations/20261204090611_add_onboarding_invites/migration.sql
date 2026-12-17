-- CreateTable
CREATE TABLE "onboarding_invites" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "recipient_email" VARCHAR(190),
    "form_config" JSONB,
    "created_by" VARCHAR(150),
    "employee_id" UUID,
    "sent_at" TIMESTAMPTZ(6),
    "used_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "onboarding_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "onboarding_invites_token_hash_key" ON "onboarding_invites"("token_hash");

-- CreateIndex
CREATE INDEX "onboarding_invites_company_id_used_at_idx" ON "onboarding_invites"("company_id", "used_at");

-- AddForeignKey
ALTER TABLE "onboarding_invites" ADD CONSTRAINT "onboarding_invites_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
