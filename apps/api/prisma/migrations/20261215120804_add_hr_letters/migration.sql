-- CreateTable
CREATE TABLE "hr_letters" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "template_type" VARCHAR(40) NOT NULL,
    "subject" VARCHAR(220) NOT NULL,
    "letter_date" DATE,
    "status" VARCHAR(30) NOT NULL DEFAULT 'draft',
    "form_values" JSONB NOT NULL,
    "created_by" VARCHAR(150),
    "updated_by" VARCHAR(150),
    "issued_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "hr_letters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hr_letters_company_id_template_type_idx" ON "hr_letters"("company_id", "template_type");

-- CreateIndex
CREATE INDEX "hr_letters_company_id_employee_id_created_at_idx" ON "hr_letters"("company_id", "employee_id", "created_at");

-- CreateIndex
CREATE INDEX "hr_letters_company_id_status_idx" ON "hr_letters"("company_id", "status");

-- CreateIndex
CREATE INDEX "employees_email_idx" ON "employees"("email");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- AddForeignKey
ALTER TABLE "hr_letters" ADD CONSTRAINT "hr_letters_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr_letters" ADD CONSTRAINT "hr_letters_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
