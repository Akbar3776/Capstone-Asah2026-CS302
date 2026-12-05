-- CreateEnum
CREATE TYPE "Segment" AS ENUM ('LANSIA', 'IBU', 'MENENGAH_ATAS', 'UMUM');

-- CreateEnum
CREATE TYPE "PriorityLabel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "SessionType" AS ENUM ('GROUP_CLASS', 'PRIVATE');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('BOOKED', 'ATTENDED', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReminderType" AS ENUM ('REMINDER', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('SCHEDULED', 'SENT', 'RESPONDED', 'NO_RESPONSE');

-- CreateEnum
CREATE TYPE "DraftSource" AS ENUM ('GEMINI', 'TEMPLATE', 'MANUAL');

-- CreateTable
CREATE TABLE "admins" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(15) NOT NULL,
    "segment" "Segment" NOT NULL,
    "remaining_sessions" INTEGER NOT NULL DEFAULT 0,
    "joined_at" DATE NOT NULL,
    "history_changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedules" (
    "id" UUID NOT NULL,
    "class_name" VARCHAR(100) NOT NULL,
    "session_type" "SessionType" NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 60,
    "coach_name" VARCHAR(100),
    "location" VARCHAR(100),
    "capacity" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "attendance" "AttendanceStatus" NOT NULL DEFAULT 'BOOKED',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminders" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "type" "ReminderType" NOT NULL,
    "status" "ReminderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "sent_at" TIMESTAMPTZ,
    "closed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drafts" (
    "id" UUID NOT NULL,
    "reminder_id" UUID NOT NULL,
    "content" VARCHAR(1000) NOT NULL,
    "source" "DraftSource" NOT NULL,
    "is_stale" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_status_events" (
    "id" UUID NOT NULL,
    "reminder_id" UUID NOT NULL,
    "from_status" "ReminderStatus",
    "to_status" "ReminderStatus" NOT NULL,
    "changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changed_by_admin_id" UUID,

    CONSTRAINT "reminder_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "priority_predictions" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "label" "PriorityLabel" NOT NULL,
    "label_rank" INTEGER NOT NULL,
    "prob_low" DOUBLE PRECISION NOT NULL,
    "prob_medium" DOUBLE PRECISION NOT NULL,
    "prob_high" DOUBLE PRECISION NOT NULL,
    "model_version" TEXT NOT NULL,
    "features" JSONB NOT NULL,
    "top_factors" JSONB,
    "predicted_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "priority_predictions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admins_email_key" ON "admins"("email");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE INDEX "schedules_starts_at_idx" ON "schedules"("starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_schedule_id_customer_id_key" ON "bookings"("schedule_id", "customer_id");

-- CreateIndex
CREATE INDEX "reminders_status_idx" ON "reminders"("status");

-- CreateIndex
CREATE INDEX "reminders_schedule_id_idx" ON "reminders"("schedule_id");

-- CreateIndex
CREATE INDEX "reminders_customer_id_idx" ON "reminders"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "drafts_reminder_id_key" ON "drafts"("reminder_id");

-- CreateIndex
CREATE INDEX "reminder_status_events_reminder_id_idx" ON "reminder_status_events"("reminder_id");

-- CreateIndex
CREATE UNIQUE INDEX "priority_predictions_customer_id_key" ON "priority_predictions"("customer_id");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_reminder_id_fkey" FOREIGN KEY ("reminder_id") REFERENCES "reminders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_status_events" ADD CONSTRAINT "reminder_status_events_reminder_id_fkey" FOREIGN KEY ("reminder_id") REFERENCES "reminders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_status_events" ADD CONSTRAINT "reminder_status_events_changed_by_admin_id_fkey" FOREIGN KEY ("changed_by_admin_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "priority_predictions" ADD CONSTRAINT "priority_predictions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
