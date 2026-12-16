-- Migration: 20261216000000_add_notification_preferences
-- Additive only: one new table. No existing table, column or row is changed.
-- No row = every optional in-app notification group enabled (previous behaviour).
-- Critical notifications (severity ERROR/CRITICAL) are always delivered regardless.

CREATE TABLE "notification_preferences" (
    "userId" TEXT NOT NULL,
    "disabledGroups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
