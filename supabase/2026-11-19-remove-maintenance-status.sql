-- Migration: Remove 'maintenance' status from vehicles table
-- Run this in your Supabase SQL Editor

UPDATE vehicles SET status = 'active' WHERE status = 'maintenance';

ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS vehicles_status_check;
ALTER TABLE vehicles
  ADD CONSTRAINT vehicles_status_check
  CHECK (status IN ('active', 'sold'));

NOTIFY pgrst, 'reload schema';
