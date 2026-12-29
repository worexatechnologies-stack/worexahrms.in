-- CreateTable
CREATE TABLE "asset_handovers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "contact_number" VARCHAR(50),
    "department_branch" VARCHAR(150),
    "handed_over_by" VARCHAR(150),
    "handover_date" DATE,
    "return_date" DATE,
    "items" JSONB NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'handed_over',
    "requester_signature" VARCHAR(200),
    "requester_name" VARCHAR(150),
    "requester_ack_date" DATE,
    "issuing_authority_signature" VARCHAR(200),
    "issuing_authority_name" VARCHAR(150),
    "return_requester_signature" VARCHAR(200),
    "return_requester_name" VARCHAR(150),
    "return_requester_date" DATE,
    "asset_received_by" VARCHAR(150),
    "return_remarks" TEXT,
    "created_by" VARCHAR(150),
    "updated_by" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "asset_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_handovers_company_id_employee_id_created_at_idx" ON "asset_handovers"("company_id", "employee_id", "created_at");

-- CreateIndex
CREATE INDEX "asset_handovers_company_id_status_idx" ON "asset_handovers"("company_id", "status");

-- AddForeignKey
ALTER TABLE "asset_handovers" ADD CONSTRAINT "asset_handovers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_handovers" ADD CONSTRAINT "asset_handovers_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
