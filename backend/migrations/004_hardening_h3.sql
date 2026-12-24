-- Hardening H3: Request Trust, Verification Signal & Abuse Control

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER is_active;

ALTER TABLE blood_requests
  ADD COLUMN IF NOT EXISTS verification_status ENUM('pending_hospital', 'verified', 'flagged') NOT NULL DEFAULT 'verified' AFTER status,
  ADD COLUMN IF NOT EXISTS verified_by BIGINT UNSIGNED NULL AFTER verification_status,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP NULL AFTER verified_by,
  ADD COLUMN IF NOT EXISTS flagged_reason VARCHAR(255) NULL AFTER verified_at,
  ADD KEY idx_request_verification (verification_status, status);
