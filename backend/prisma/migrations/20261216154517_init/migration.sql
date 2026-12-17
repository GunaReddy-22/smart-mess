-- CreateEnum
CREATE TYPE "MessId" AS ENUM ('MESS_A', 'MESS_B');

-- CreateEnum
CREATE TYPE "AssignedMessScope" AS ENUM ('MESS_A', 'MESS_B', 'ALL');

-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('ACTIVE', 'REBATE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('OCW_ADMIN', 'VENDOR');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CouponStatus" AS ENUM ('ISSUED', 'REDEEMED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SwapStatus" AS ENUM ('QUEUED', 'MATCHED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "roll_number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "college_email" TEXT NOT NULL,
    "allotted_mess" "MessId" NOT NULL,
    "qr_token" UUID NOT NULL,
    "qr_regenerated_at" TIMESTAMP(3),
    "photo_url" TEXT,
    "status" "StudentStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_logs" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "roll_number" TEXT NOT NULL,
    "mess_id" "MessId" NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scanned_by_vendor_id" UUID NOT NULL,
    "manual_override" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "meal_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mess_config" (
    "meal_type" "MealType" NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "skip_cutoff_hours" INTEGER NOT NULL DEFAULT 3,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mess_config_pkey" PRIMARY KEY ("meal_type")
);

-- CreateTable
CREATE TABLE "date_overrides" (
    "id" UUID NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "reason" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "date_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_users" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "assigned_mess" "AssignedMessScope" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_roll_number" TEXT,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rebate_requests" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "start_date" VARCHAR(10) NOT NULL,
    "end_date" VARCHAR(10) NOT NULL,
    "reason" TEXT NOT NULL,
    "approval_status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rebate_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_coupons" (
    "id" UUID NOT NULL,
    "coupon_token" UUID NOT NULL,
    "issued_for_mess" "MessId" NOT NULL,
    "valid_date" VARCHAR(10) NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "host_roll_number" TEXT NOT NULL,
    "status" "CouponStatus" NOT NULL DEFAULT 'ISSUED',
    "redeemed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_opt_outs" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "mess_id" "MessId" NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meal_opt_outs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mess_swap_requests" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "from_mess" "MessId" NOT NULL,
    "to_mess" "MessId" NOT NULL,
    "cycle_month" VARCHAR(7) NOT NULL,
    "status" "SwapStatus" NOT NULL DEFAULT 'QUEUED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mess_swap_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_schedules" (
    "id" UUID NOT NULL,
    "mess_id" "MessId" NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "items" JSONB NOT NULL,
    "effective_from" VARCHAR(10) NOT NULL,

    CONSTRAINT "menu_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_feedback" (
    "id" UUID NOT NULL,
    "meal_log_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "mess_id" "MessId" NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "photo_url" TEXT,
    "ticket_status" TEXT NOT NULL DEFAULT 'NONE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meal_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "students_roll_number_key" ON "students"("roll_number");

-- CreateIndex
CREATE UNIQUE INDEX "students_college_email_key" ON "students"("college_email");

-- CreateIndex
CREATE UNIQUE INDEX "students_qr_token_key" ON "students"("qr_token");

-- CreateIndex
CREATE INDEX "students_allotted_mess_status_idx" ON "students"("allotted_mess", "status");

-- CreateIndex
CREATE INDEX "meal_logs_mess_id_date_meal_type_idx" ON "meal_logs"("mess_id", "date", "meal_type");

-- CreateIndex
CREATE INDEX "meal_logs_student_id_date_idx" ON "meal_logs"("student_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "meal_logs_roll_number_date_meal_type_key" ON "meal_logs"("roll_number", "date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "date_overrides_date_key" ON "date_overrides"("date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_username_key" ON "staff_users"("username");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_target_roll_number_idx" ON "audit_logs"("target_roll_number");

-- CreateIndex
CREATE INDEX "rebate_requests_student_id_start_date_end_date_idx" ON "rebate_requests"("student_id", "start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "guest_coupons_coupon_token_key" ON "guest_coupons"("coupon_token");

-- CreateIndex
CREATE INDEX "guest_coupons_issued_for_mess_valid_date_meal_type_idx" ON "guest_coupons"("issued_for_mess", "valid_date", "meal_type");

-- CreateIndex
CREATE INDEX "meal_opt_outs_mess_id_date_meal_type_idx" ON "meal_opt_outs"("mess_id", "date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "meal_opt_outs_student_id_date_meal_type_key" ON "meal_opt_outs"("student_id", "date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "mess_swap_requests_student_id_cycle_month_key" ON "mess_swap_requests"("student_id", "cycle_month");

-- CreateIndex
CREATE INDEX "menu_schedules_mess_id_day_of_week_meal_type_idx" ON "menu_schedules"("mess_id", "day_of_week", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "meal_feedback_meal_log_id_key" ON "meal_feedback"("meal_log_id");

-- AddForeignKey
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_logs" ADD CONSTRAINT "meal_logs_scanned_by_vendor_id_fkey" FOREIGN KEY ("scanned_by_vendor_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mess_config" ADD CONSTRAINT "mess_config_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "date_overrides" ADD CONSTRAINT "date_overrides_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rebate_requests" ADD CONSTRAINT "rebate_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rebate_requests" ADD CONSTRAINT "rebate_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "staff_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_opt_outs" ADD CONSTRAINT "meal_opt_outs_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mess_swap_requests" ADD CONSTRAINT "mess_swap_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_feedback" ADD CONSTRAINT "meal_feedback_meal_log_id_fkey" FOREIGN KEY ("meal_log_id") REFERENCES "meal_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_feedback" ADD CONSTRAINT "meal_feedback_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
