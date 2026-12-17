-- CreateTable
CREATE TABLE "employee_onboardings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "applicant_id" UUID,
    "status" VARCHAR(40) NOT NULL DEFAULT 'draft',
    "form_config" JSONB,
    "job_assignment" JSONB,
    "personal_info" JSONB,
    "bank_statutory" JSONB,
    "family_nomination" JSONB,
    "documents" JSONB,
    "section_reviews" JSONB,
    "review_remarks" TEXT,
    "setup_token_hash" VARCHAR(128),
    "setup_token_expires_at" TIMESTAMPTZ(6),
    "welcome_email_sent_at" TIMESTAMPTZ(6),
    "initiated_at" TIMESTAMPTZ(6),
    "initiated_by" VARCHAR(150),
    "password_set_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6),
    "resubmitted_at" TIMESTAMPTZ(6),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by" VARCHAR(150),
    "verified_at" TIMESTAMPTZ(6),
    "verified_by" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_onboardings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_onboardings_employee_id_key" ON "employee_onboardings"("employee_id");

-- CreateIndex
CREATE INDEX "employee_onboardings_company_id_status_idx" ON "employee_onboardings"("company_id", "status");

-- CreateIndex
CREATE INDEX "employee_onboardings_setup_token_hash_idx" ON "employee_onboardings"("setup_token_hash");

-- AddForeignKey
ALTER TABLE "employee_onboardings" ADD CONSTRAINT "employee_onboardings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_onboardings" ADD CONSTRAINT "employee_onboardings_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
