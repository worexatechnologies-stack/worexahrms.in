-- CreateTable
CREATE TABLE "password_reset_otps" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "otp_hash" VARCHAR(128) NOT NULL,
    "reset_token_hash" VARCHAR(128),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "used_at" TIMESTAMPTZ(6),
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_otps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_otps_reset_token_hash_key" ON "password_reset_otps"("reset_token_hash");

-- CreateIndex
CREATE INDEX "password_reset_otps_email_used_at_created_at_idx" ON "password_reset_otps"("email", "used_at", "created_at" DESC);

-- CreateIndex
CREATE INDEX "password_reset_otps_company_id_subject_id_role_idx" ON "password_reset_otps"("company_id", "subject_id", "role");

-- AddForeignKey
ALTER TABLE "password_reset_otps" ADD CONSTRAINT "password_reset_otps_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
