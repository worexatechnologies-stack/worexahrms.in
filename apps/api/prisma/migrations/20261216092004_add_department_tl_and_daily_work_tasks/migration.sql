-- AlterTable
ALTER TABLE "departments" ADD COLUMN     "team_lead_id" UUID;

-- CreateTable
CREATE TABLE "daily_work_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "employee_id" UUID NOT NULL,
    "assigned_by_id" UUID,
    "assigned_by_name" VARCHAR(150),
    "assigned_by_role" VARCHAR(30),
    "task_date" DATE NOT NULL,
    "serial_order" INTEGER NOT NULL DEFAULT 1,
    "assigned_task" TEXT NOT NULL,
    "daily_target" TEXT,
    "completed_task" TEXT,
    "pending_task" TEXT,
    "completion_percent" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'pending',
    "remarks" TEXT,
    "team_leader_review" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_by_name" VARCHAR(150),
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "daily_work_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_work_tasks_company_id_employee_id_task_date_idx" ON "daily_work_tasks"("company_id", "employee_id", "task_date");

-- CreateIndex
CREATE INDEX "daily_work_tasks_company_id_department_id_task_date_idx" ON "daily_work_tasks"("company_id", "department_id", "task_date");

-- CreateIndex
CREATE INDEX "daily_work_tasks_company_id_task_date_idx" ON "daily_work_tasks"("company_id", "task_date");

-- CreateIndex
CREATE INDEX "departments_company_id_team_lead_id_idx" ON "departments"("company_id", "team_lead_id");

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_team_lead_id_fkey" FOREIGN KEY ("team_lead_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_tasks" ADD CONSTRAINT "daily_work_tasks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_tasks" ADD CONSTRAINT "daily_work_tasks_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_tasks" ADD CONSTRAINT "daily_work_tasks_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_tasks" ADD CONSTRAINT "daily_work_tasks_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_tasks" ADD CONSTRAINT "daily_work_tasks_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
