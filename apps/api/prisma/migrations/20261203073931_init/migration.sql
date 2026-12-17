-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "db_name" VARCHAR(80) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(30) NOT NULL DEFAULT 'hr',
    "status" VARCHAR(30) NOT NULL DEFAULT 'active',
    "profile_image" TEXT,
    "branch" VARCHAR(120),
    "department" VARCHAR(120),
    "designation" VARCHAR(120),
    "employee_code" VARCHAR(60),
    "joining_date" DATE,
    "phone" VARCHAR(50),
    "reporting_manager" VARCHAR(150),
    "sound_enabled" BOOLEAN NOT NULL DEFAULT true,
    "voice_enabled" BOOLEAN NOT NULL DEFAULT true,
    "voice_volume" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "selected_voice" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "color" VARCHAR(30) NOT NULL DEFAULT '#6366f1',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "employee_code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "phone" VARCHAR(50),
    "department" VARCHAR(120),
    "designation" VARCHAR(120),
    "branch" VARCHAR(120),
    "employment_type" VARCHAR(40) NOT NULL DEFAULT 'full_time',
    "basic_salary" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'active',
    "role" VARCHAR(30) NOT NULL DEFAULT 'employee',
    "password_hash" VARCHAR(255) NOT NULL,
    "joining_date" DATE,
    "date_of_birth" DATE,
    "profile_image" TEXT,
    "reporting_manager" VARCHAR(150),
    "shift" VARCHAR(150),
    "is_paused" BOOLEAN NOT NULL DEFAULT false,
    "sound_enabled" BOOLEAN NOT NULL DEFAULT true,
    "voice_enabled" BOOLEAN NOT NULL DEFAULT true,
    "voice_volume" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "selected_voice" VARCHAR(150),
    "personal_profile" JSONB,
    "emergency_contact" JSONB,
    "employment_details" JSONB,
    "compensation_details" JSONB,
    "it_profile" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "team_lead_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "department" VARCHAR(120),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "team_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("team_id","employee_id")
);

-- CreateTable
CREATE TABLE "wfh_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(64),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wfh_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "wfh_request_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "date" DATE NOT NULL,
    "check_in" VARCHAR(16),
    "check_out" VARCHAR(16),
    "status" VARCHAR(30) NOT NULL DEFAULT 'present',
    "late_minutes" INTEGER NOT NULL DEFAULT 0,
    "lunch_late_minutes" INTEGER NOT NULL DEFAULT 0,
    "evening_late_minutes" INTEGER NOT NULL DEFAULT 0,
    "total_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "break_start_time" VARCHAR(16),
    "mode" VARCHAR(20) NOT NULL DEFAULT 'office',
    "work_mode" VARCHAR(20) NOT NULL DEFAULT 'office',
    "source" VARCHAR(30),
    "daily_task_update" TEXT,
    "daily_task_updated_at" TIMESTAMPTZ(6),
    "task_status" VARCHAR(30),
    "active_activity_type" VARCHAR(30) NOT NULL DEFAULT 'working',
    "clock_in_at" TIMESTAMPTZ(6),
    "checkout_at" TIMESTAMPTZ(6),
    "last_resumed_at" TIMESTAMPTZ(6),
    "is_checked_in" BOOLEAN NOT NULL DEFAULT true,
    "is_checked_out" BOOLEAN NOT NULL DEFAULT false,
    "accumulated_work_seconds" INTEGER NOT NULL DEFAULT 0,
    "accumulated_meeting_seconds" INTEGER NOT NULL DEFAULT 0,
    "accumulated_lunch_seconds" INTEGER NOT NULL DEFAULT 0,
    "accumulated_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "accumulated_extended_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "wfh_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "office_working_seconds" INTEGER NOT NULL DEFAULT 0,
    "presence_pause_seconds" INTEGER NOT NULL DEFAULT 0,
    "approved_late_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "required_work_seconds" INTEGER NOT NULL DEFAULT 28800,
    "overtime_seconds" INTEGER NOT NULL DEFAULT 0,
    "overtime_hours" VARCHAR(16),
    "worked_seconds" INTEGER NOT NULL DEFAULT 0,
    "working_hours" VARCHAR(16),
    "net_working_hours" VARCHAR(16),
    "is_paused" BOOLEAN NOT NULL DEFAULT false,
    "hr_timer_paused" BOOLEAN NOT NULL DEFAULT false,
    "hr_pause_started_at" TIMESTAMPTZ(6),
    "hr_pause_reason" VARCHAR(255),
    "hr_pause_by" VARCHAR(64),
    "hr_pause_by_name" VARCHAR(120),
    "paused_at" TIMESTAMPTZ(6),
    "paused_by" VARCHAR(64),
    "pause_reason" VARCHAR(255),
    "resumed_at" TIMESTAMPTZ(6),
    "resumed_by" VARCHAR(64),
    "hr_force_stopped" BOOLEAN NOT NULL DEFAULT false,
    "hr_force_stop_reason" VARCHAR(255),
    "hr_force_stop_by" VARCHAR(64),
    "hr_force_stop_at" TIMESTAMPTZ(6),
    "presence_resume_activity_type" VARCHAR(30),
    "activity_paused_by_meeting" VARCHAR(30),
    "meeting_start_during_break_at" TIMESTAMPTZ(6),
    "checkin_lat" DECIMAL(10,7),
    "checkin_lng" DECIMAL(10,7),
    "checkin_accuracy" VARCHAR(50),
    "checkin_location" VARCHAR(150),
    "checkin_device" VARCHAR(150),
    "checkin_user_agent" VARCHAR(500),
    "checkin_platform" VARCHAR(100),
    "checkin_language" VARCHAR(50),
    "checkin_screen" VARCHAR(50),
    "checkin_timezone" VARCHAR(100),
    "breaks" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_sessions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "attendance_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "break_type" VARCHAR(30) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "expected_end_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "extension_minutes" INTEGER NOT NULL DEFAULT 0,
    "extension_reason" TEXT,
    "extended_by" VARCHAR(64),
    "extended_at" TIMESTAMPTZ(6),
    "late_start_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_return_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_return_approved" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(30) NOT NULL DEFAULT 'active',
    "source" VARCHAR(30),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "break_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "attendance_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "date" DATE NOT NULL,
    "request_time" VARCHAR(16),
    "request_type" VARCHAR(40) NOT NULL,
    "break_type" VARCHAR(30),
    "requested_minutes" INTEGER,
    "approved_minutes" INTEGER,
    "duration_minutes" INTEGER,
    "extend_minutes" INTEGER,
    "late_return_seconds" INTEGER,
    "working_seconds_credited" INTEGER,
    "reason" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "approved_by" VARCHAR(64),
    "approved_at" TIMESTAMPTZ(6),
    "rejected_by" VARCHAR(64),
    "rejected_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "break_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaves" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "leave_type" VARCHAR(40) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(64),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wfh_status_updates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "employee_name" VARCHAR(150),
    "status" VARCHAR(40) NOT NULL,
    "custom_status" TEXT,
    "date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wfh_status_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wfh_sleep_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "employee_name" VARCHAR(150),
    "date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "decided_by" VARCHAR(64),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wfh_sleep_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "title" VARCHAR(200) NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payrolls" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "basic_salary" DECIMAL(12,2) NOT NULL,
    "allowances" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "net_salary" DECIMAL(12,2) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payrolls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payroll_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "user_id" VARCHAR(64),
    "recipient_id" VARCHAR(64),
    "role" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" TEXT NOT NULL,
    "type" VARCHAR(30) NOT NULL DEFAULT 'info',
    "event_id" VARCHAR(255),
    "event_type" VARCHAR(120),
    "speak_text" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "is_cleared" BOOLEAN NOT NULL DEFAULT false,
    "source_employee_id" VARCHAR(64),
    "source_employee_name" VARCHAR(150),
    "source_request_id" VARCHAR(120),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_settings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "key" VARCHAR(120) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" VARCHAR(64),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "ip" VARCHAR(64) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "success" BOOLEAN NOT NULL DEFAULT false,
    "reason" VARCHAR(120),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "user_id" VARCHAR(64) NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "platform" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webauthn_credentials" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "user_id" VARCHAR(64) NOT NULL,
    "email" VARCHAR(190) NOT NULL,
    "credential_id" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "device_name" VARCHAR(150),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),

    CONSTRAINT "webauthn_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webauthn_challenges" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "challenge" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webauthn_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "actor_id" VARCHAR(64),
    "actor_role" VARCHAR(30),
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(64),
    "details" JSONB,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "queue" VARCHAR(60) NOT NULL DEFAULT 'default',
    "type" VARCHAR(100) NOT NULL,
    "payload" JSONB,
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_postings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "title" VARCHAR(180) NOT NULL,
    "department" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "requirements" TEXT,
    "location" VARCHAR(120) NOT NULL DEFAULT 'Office',
    "employment_type" VARCHAR(50) NOT NULL DEFAULT 'full_time',
    "salary_range" VARCHAR(120),
    "status" VARCHAR(30) NOT NULL DEFAULT 'open',
    "created_by" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "job_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applicants" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(150) NOT NULL,
    "candidate_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(190),
    "phone" VARCHAR(50),
    "position" VARCHAR(150),
    "department" VARCHAR(120),
    "source" VARCHAR(80) NOT NULL DEFAULT 'Direct',
    "interview_date" VARCHAR(30),
    "experience_years" DOUBLE PRECISION,
    "location" VARCHAR(120),
    "employment_type" VARCHAR(50),
    "recruiter_notes" TEXT,
    "resume_text" TEXT,
    "cover_letter" TEXT,
    "stage" VARCHAR(30) NOT NULL DEFAULT 'applied',
    "rating" INTEGER NOT NULL DEFAULT 0,
    "notes" JSONB,
    "created_by" VARCHAR(64),
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "applicants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assigned_to_id" UUID,
    "legacy_mongo_id" VARCHAR(24),
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "key_results" JSONB,
    "assigned_to" VARCHAR(64),
    "department" VARCHAR(120),
    "quarter" VARCHAR(30),
    "year" INTEGER,
    "target_date" VARCHAR(40),
    "target" VARCHAR(255),
    "progress" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'on_track',
    "created_by" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_reviews" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "title" VARCHAR(200) NOT NULL,
    "reviewer_id" VARCHAR(64) NOT NULL,
    "type" VARCHAR(30) NOT NULL DEFAULT 'quarterly',
    "period" VARCHAR(40),
    "cycle_id" VARCHAR(64),
    "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
    "ratings" JSONB,
    "comments" TEXT,
    "strengths" TEXT,
    "improvements" TEXT,
    "overall_rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "helpdesk_tickets" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "subject" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "priority" VARCHAR(30) NOT NULL DEFAULT 'medium',
    "status" VARCHAR(30) NOT NULL DEFAULT 'open',
    "created_by" VARCHAR(64) NOT NULL,
    "assigned_to" VARCHAR(64),
    "employee_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "helpdesk_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "helpdesk_ticket_comments" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_id" VARCHAR(64) NOT NULL,
    "author_name" VARCHAR(150) NOT NULL,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "helpdesk_ticket_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_rooms" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "name" VARCHAR(150) NOT NULL,
    "department" VARCHAR(120),
    "type" VARCHAR(50),
    "hr_included" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "sender_id" VARCHAR(64) NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_room_reads" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "user_id" VARCHAR(64) NOT NULL,
    "last_read_at" TIMESTAMPTZ(6),

    CONSTRAINT "chat_room_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_chat_messages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legacy_mongo_id" VARCHAR(24),
    "conversation_id" VARCHAR(120) NOT NULL,
    "author_id" VARCHAR(64),
    "author" VARCHAR(150),
    "role" VARCHAR(50),
    "text" TEXT NOT NULL,
    "attachments" JSONB,
    "reply_to" JSONB,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "reactions" JSONB,
    "status" VARCHAR(30),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "migration_id_maps" (
    "id" UUID NOT NULL,
    "source_db" VARCHAR(80) NOT NULL,
    "collection_name" VARCHAR(80) NOT NULL,
    "legacy_id" VARCHAR(64) NOT NULL,
    "target_uuid" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migration_id_maps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_legacy_mongo_id_key" ON "companies"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "companies_slug_key" ON "companies"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "companies_db_name_key" ON "companies"("db_name");

-- CreateIndex
CREATE INDEX "users_company_id_legacy_mongo_id_idx" ON "users"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_company_id_email_key" ON "users"("company_id", "email");

-- CreateIndex
CREATE INDEX "departments_company_id_legacy_mongo_id_idx" ON "departments"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_company_id_name_key" ON "departments"("company_id", "name");

-- CreateIndex
CREATE INDEX "employees_company_id_status_idx" ON "employees"("company_id", "status");

-- CreateIndex
CREATE INDEX "employees_company_id_department_status_idx" ON "employees"("company_id", "department", "status");

-- CreateIndex
CREATE INDEX "employees_company_id_branch_status_idx" ON "employees"("company_id", "branch", "status");

-- CreateIndex
CREATE INDEX "employees_company_id_legacy_mongo_id_idx" ON "employees"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "employees_company_id_date_of_birth_idx" ON "employees"("company_id", "date_of_birth");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_employee_code_key" ON "employees"("company_id", "employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_email_key" ON "employees"("company_id", "email");

-- CreateIndex
CREATE INDEX "teams_company_id_legacy_mongo_id_idx" ON "teams"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "teams_company_id_name_key" ON "teams"("company_id", "name");

-- CreateIndex
CREATE INDEX "wfh_requests_company_id_status_created_at_idx" ON "wfh_requests"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "wfh_requests_company_id_employee_id_status_created_at_idx" ON "wfh_requests"("company_id", "employee_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "wfh_requests_company_id_status_start_date_end_date_idx" ON "wfh_requests"("company_id", "status", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "wfh_requests_company_id_legacy_mongo_id_idx" ON "wfh_requests"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "attendance_records_company_id_date_idx" ON "attendance_records"("company_id", "date" DESC);

-- CreateIndex
CREATE INDEX "attendance_records_company_id_employee_id_date_idx" ON "attendance_records"("company_id", "employee_id", "date" DESC);

-- CreateIndex
CREATE INDEX "attendance_records_company_id_date_status_idx" ON "attendance_records"("company_id", "date", "status");

-- CreateIndex
CREATE INDEX "attendance_records_company_id_is_checked_out_idx" ON "attendance_records"("company_id", "is_checked_out");

-- CreateIndex
CREATE INDEX "attendance_records_company_id_legacy_mongo_id_idx" ON "attendance_records"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_company_id_employee_id_date_key" ON "attendance_records"("company_id", "employee_id", "date");

-- CreateIndex
CREATE INDEX "break_sessions_company_id_employee_id_attendance_id_status_idx" ON "break_sessions"("company_id", "employee_id", "attendance_id", "status");

-- CreateIndex
CREATE INDEX "break_sessions_company_id_attendance_id_idx" ON "break_sessions"("company_id", "attendance_id");

-- CreateIndex
CREATE INDEX "break_sessions_company_id_status_idx" ON "break_sessions"("company_id", "status");

-- CreateIndex
CREATE INDEX "break_sessions_company_id_started_at_idx" ON "break_sessions"("company_id", "started_at");

-- CreateIndex
CREATE INDEX "break_sessions_company_id_legacy_mongo_id_idx" ON "break_sessions"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "break_requests_company_id_status_created_at_idx" ON "break_requests"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "break_requests_company_id_employee_id_date_status_idx" ON "break_requests"("company_id", "employee_id", "date", "status");

-- CreateIndex
CREATE INDEX "break_requests_company_id_legacy_mongo_id_idx" ON "break_requests"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "leaves_company_id_status_created_at_idx" ON "leaves"("company_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "leaves_company_id_employee_id_status_created_at_idx" ON "leaves"("company_id", "employee_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "leaves_company_id_status_start_date_end_date_idx" ON "leaves"("company_id", "status", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "leaves_company_id_legacy_mongo_id_idx" ON "leaves"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "wfh_status_updates_company_id_employee_id_date_created_at_idx" ON "wfh_status_updates"("company_id", "employee_id", "date", "created_at" DESC);

-- CreateIndex
CREATE INDEX "wfh_status_updates_company_id_date_idx" ON "wfh_status_updates"("company_id", "date");

-- CreateIndex
CREATE INDEX "wfh_status_updates_company_id_legacy_mongo_id_idx" ON "wfh_status_updates"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "wfh_sleep_requests_company_id_employee_id_date_status_idx" ON "wfh_sleep_requests"("company_id", "employee_id", "date", "status");

-- CreateIndex
CREATE INDEX "wfh_sleep_requests_company_id_legacy_mongo_id_idx" ON "wfh_sleep_requests"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "holidays_company_id_legacy_mongo_id_idx" ON "holidays"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_company_id_date_key" ON "holidays"("company_id", "date");

-- CreateIndex
CREATE INDEX "payrolls_company_id_year_month_idx" ON "payrolls"("company_id", "year" DESC, "month" DESC);

-- CreateIndex
CREATE INDEX "payrolls_company_id_employee_id_year_idx" ON "payrolls"("company_id", "employee_id", "year" DESC);

-- CreateIndex
CREATE INDEX "payrolls_company_id_legacy_mongo_id_idx" ON "payrolls"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "payrolls_company_id_employee_id_month_year_key" ON "payrolls"("company_id", "employee_id", "month", "year");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_payroll_id_key" ON "payslips"("payroll_id");

-- CreateIndex
CREATE INDEX "payslips_company_id_legacy_mongo_id_idx" ON "payslips"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "notifications_company_id_user_id_role_is_cleared_created_at_idx" ON "notifications"("company_id", "user_id", "role", "is_cleared", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_company_id_user_id_role_is_cleared_is_read_idx" ON "notifications"("company_id", "user_id", "role", "is_cleared", "is_read");

-- CreateIndex
CREATE INDEX "notifications_company_id_role_created_at_idx" ON "notifications"("company_id", "role", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_company_id_event_id_idx" ON "notifications"("company_id", "event_id");

-- CreateIndex
CREATE INDEX "notifications_company_id_event_type_idx" ON "notifications"("company_id", "event_type");

-- CreateIndex
CREATE INDEX "notifications_company_id_legacy_mongo_id_idx" ON "notifications"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_settings_company_id_key_key" ON "company_settings"("company_id", "key");

-- CreateIndex
CREATE INDEX "login_attempts_ip_success_created_at_idx" ON "login_attempts"("ip", "success", "created_at" DESC);

-- CreateIndex
CREATE INDEX "login_attempts_email_success_created_at_idx" ON "login_attempts"("email", "success", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_subject_id_role_idx" ON "refresh_tokens"("subject_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE INDEX "device_tokens_company_id_user_id_idx" ON "device_tokens"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "webauthn_credentials_company_id_email_idx" ON "webauthn_credentials"("company_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "webauthn_credentials_company_id_user_id_key" ON "webauthn_credentials"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "webauthn_challenges_challenge_key" ON "webauthn_challenges"("challenge");

-- CreateIndex
CREATE INDEX "audit_logs_company_id_created_at_idx" ON "audit_logs"("company_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_company_id_entity_type_entity_id_idx" ON "audit_logs"("company_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "background_jobs_company_id_queue_status_available_at_idx" ON "background_jobs"("company_id", "queue", "status", "available_at");

-- CreateIndex
CREATE INDEX "job_postings_company_id_status_idx" ON "job_postings"("company_id", "status");

-- CreateIndex
CREATE INDEX "applicants_company_id_stage_idx" ON "applicants"("company_id", "stage");

-- CreateIndex
CREATE INDEX "applicants_company_id_job_id_idx" ON "applicants"("company_id", "job_id");

-- CreateIndex
CREATE INDEX "goals_company_id_status_idx" ON "goals"("company_id", "status");

-- CreateIndex
CREATE INDEX "goals_company_id_assigned_to_id_idx" ON "goals"("company_id", "assigned_to_id");

-- CreateIndex
CREATE INDEX "performance_reviews_company_id_employee_id_idx" ON "performance_reviews"("company_id", "employee_id");

-- CreateIndex
CREATE INDEX "performance_reviews_company_id_status_idx" ON "performance_reviews"("company_id", "status");

-- CreateIndex
CREATE INDEX "helpdesk_tickets_company_id_status_idx" ON "helpdesk_tickets"("company_id", "status");

-- CreateIndex
CREATE INDEX "helpdesk_tickets_company_id_created_by_idx" ON "helpdesk_tickets"("company_id", "created_by");

-- CreateIndex
CREATE INDEX "helpdesk_ticket_comments_ticket_id_idx" ON "helpdesk_ticket_comments"("ticket_id");

-- CreateIndex
CREATE INDEX "chat_rooms_company_id_legacy_mongo_id_idx" ON "chat_rooms"("company_id", "legacy_mongo_id");

-- CreateIndex
CREATE INDEX "chat_messages_room_id_created_at_idx" ON "chat_messages"("room_id", "created_at");

-- CreateIndex
CREATE INDEX "chat_room_reads_company_id_user_id_room_id_idx" ON "chat_room_reads"("company_id", "user_id", "room_id");

-- CreateIndex
CREATE INDEX "team_chat_messages_company_id_conversation_id_created_at_idx" ON "team_chat_messages"("company_id", "conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "migration_id_maps_target_uuid_idx" ON "migration_id_maps"("target_uuid");

-- CreateIndex
CREATE UNIQUE INDEX "migration_id_maps_source_db_collection_name_legacy_id_key" ON "migration_id_maps"("source_db", "collection_name", "legacy_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_team_lead_id_fkey" FOREIGN KEY ("team_lead_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_requests" ADD CONSTRAINT "wfh_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_requests" ADD CONSTRAINT "wfh_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_wfh_request_id_fkey" FOREIGN KEY ("wfh_request_id") REFERENCES "wfh_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_sessions" ADD CONSTRAINT "break_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_sessions" ADD CONSTRAINT "break_sessions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_sessions" ADD CONSTRAINT "break_sessions_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "attendance_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_status_updates" ADD CONSTRAINT "wfh_status_updates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_status_updates" ADD CONSTRAINT "wfh_status_updates_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_sleep_requests" ADD CONSTRAINT "wfh_sleep_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wfh_sleep_requests" ADD CONSTRAINT "wfh_sleep_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payroll_id_fkey" FOREIGN KEY ("payroll_id") REFERENCES "payrolls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webauthn_credentials" ADD CONSTRAINT "webauthn_credentials_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webauthn_challenges" ADD CONSTRAINT "webauthn_challenges_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applicants" ADD CONSTRAINT "applicants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applicants" ADD CONSTRAINT "applicants_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "job_postings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "helpdesk_tickets" ADD CONSTRAINT "helpdesk_tickets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "helpdesk_ticket_comments" ADD CONSTRAINT "helpdesk_ticket_comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "helpdesk_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "chat_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_room_reads" ADD CONSTRAINT "chat_room_reads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_room_reads" ADD CONSTRAINT "chat_room_reads_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "chat_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_chat_messages" ADD CONSTRAINT "team_chat_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
